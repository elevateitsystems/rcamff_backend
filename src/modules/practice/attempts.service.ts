import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Prisma, type AttemptStatus, type ExamAttempt } from '@prisma/client';
import { Queue } from 'bullmq';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { MarkingService, markingUnavailable } from '../../ai/marking.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EntitlementsService } from '../billing/entitlements.service';
import type {
  AttemptListItem,
  AttemptResponse,
  SaveAttemptDto,
  StartAttemptResponse,
  SubmitAttemptDto,
  SubmitAttemptResponse,
} from './dto/practice.dto';
import {
  json,
  secondsLeft,
  toAttemptView,
  toReportView,
} from './practice.mappers';

/** Network latency allowance after the deadline (owner decision: 10 s). */
export const GRACE_MS = 10_000;
export const EXAM_EXPIRY_QUEUE = 'exam-expiry';
/** A marking that has run this long was lost (e.g. the server restarted) and may be started again. */
export const MARKING_STALE_MS = 180_000;
/** Waits between background marking tries. After the last one an admin is alerted. */
export const MARKING_RETRY_MS = [1, 5, 15, 60].map((min) => min * 60_000);
const POLL_MS = 500;
/** Longer than one marking can take, so a second submit gets the first one's result. */
const MAX_WAIT_MS = 95_000;

type MarkOutcome = 'submitted' | 'busy' | 'failed' | 'gone';
type Claim =
  | { state: 'claimed'; attempt: ExamAttempt }
  | { state: 'submitted' | 'busy' | 'gone' };
interface Answer {
  text: string;
  impression: string;
  timedOut: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class AttemptsService {
  private readonly logger = new Logger(AttemptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly marking: MarkingService,
    @InjectQueue(EXAM_EXPIRY_QUEUE) private readonly queue: Queue,
  ) {}

  private expired(a: Pick<ExamAttempt, 'deadlineAt'>, now = Date.now()) {
    return now > a.deadlineAt.getTime() + GRACE_MS;
  }

  private markingNow(
    a: Pick<ExamAttempt, 'markingStatus' | 'markingStartedAt'>,
  ) {
    return (
      a.markingStatus === 'running' &&
      (a.markingStartedAt?.getTime() ?? 0) > Date.now() - MARKING_STALE_MS
    );
  }

  private async balance(userId: string) {
    const { examiner } = await this.entitlements.forUser(userId);
    return examiner;
  }

  // ───────────── E1 start / resume ─────────────

  async start(userId: string, caseId: string): Promise<StartAttemptResponse> {
    const c = await this.prisma.case.findFirst({
      where: { id: caseId, status: 'published' },
    });
    if (!c) throw AppException.notFound('Case not found.');

    // Resume an active attempt without charging (refresh, double click, navigation).
    const active = await this.prisma.examAttempt.findFirst({
      where: { userId, caseId, status: 'active' },
    });
    if (active) {
      // Time ran out while away: mark it in the background. The page shows 0 seconds left and submits.
      if (this.expired(active)) await this.queueMarking(active);
      return this.response(active, false);
    }

    let attempt: ExamAttempt;
    try {
      attempt = await this.prisma.$transaction(async (tx) => {
        // Serialise starts for this user so concurrent requests can't overspend the balance.
        await tx.$executeRaw`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`;
        const ent = await this.entitlements.forUser(userId, tx);
        const blocker = EntitlementsService.examBlocker(ent, c);
        if (blocker)
          throw new AppException(
            blocker.code === 'CASE_LOCKED'
              ? HttpStatus.FORBIDDEN
              : HttpStatus.UNPROCESSABLE_ENTITY,
            ErrorCode[blocker.code],
            blocker.message,
          );
        const startedAt = new Date();
        const durationSeconds = c.examMinutes * 60;
        return tx.examAttempt.create({
          data: {
            userId,
            caseId: c.id,
            caseCode: c.code,
            startedAt,
            durationSeconds,
            deadlineAt: new Date(startedAt.getTime() + durationSeconds * 1000),
          },
        });
      });
    } catch (e) {
      // Lost a race with a concurrent start: the partial unique index kept one active attempt.
      if (isUnique(e)) {
        const winner = await this.prisma.examAttempt.findFirstOrThrow({
          where: { userId, caseId, status: 'active' },
        });
        return this.response(winner, false);
      }
      throw e;
    }

    await this.queueMarking(attempt);
    return this.response(attempt, true);
  }

  private async response(
    a: ExamAttempt,
    charged: boolean,
  ): Promise<StartAttemptResponse> {
    const examiner = await this.balance(a.userId);
    return {
      attempt: toAttemptView(a),
      charged,
      secondsLeft: secondsLeft(a),
      serverNow: new Date().toISOString(),
      examiner,
    };
  }

  // ───────────── E2 / E3 read ─────────────

  async list(
    userId: string,
    status?: AttemptStatus,
  ): Promise<{ attempts: AttemptListItem[]; serverNow: string }> {
    await this.queueExpired({ userId }); // never waits for the AI
    const rows = await this.prisma.examAttempt.findMany({
      where: { userId, ...(status ? { status } : {}) },
      orderBy: { startedAt: 'desc' },
      take: 500,
    });
    const now = Date.now();
    return {
      attempts: rows.map((a) => ({
        ...toAttemptView(a),
        caseCode: a.caseCode,
        secondsLeft: secondsLeft(a, now),
      })),
      serverNow: new Date(now).toISOString(),
    };
  }

  async get(userId: string, id: string): Promise<AttemptResponse> {
    const a = await this.owned(userId, id);
    if (a.status === 'active' && this.expired(a)) await this.queueMarking(a);
    return {
      attempt: toAttemptView(a),
      secondsLeft: secondsLeft(a),
      serverNow: new Date().toISOString(),
      examiner: await this.balance(userId),
    };
  }

  private async owned(userId: string, id: string) {
    const a = await this.prisma.examAttempt.findFirst({
      where: { id, userId },
    });
    if (!a) throw AppException.notFound('Attempt not found.');
    return a;
  }

  // ───────────── E4 autosave ─────────────

  async save(
    userId: string,
    id: string,
    dto: SaveAttemptDto,
  ): Promise<AttemptResponse> {
    const a = await this.owned(userId, id);
    if (a.status !== 'active')
      throw AppException.conflict(
        ErrorCode.ATTEMPT_NOT_ACTIVE,
        'This attempt has already been submitted.',
      );
    if (this.markingNow(a))
      throw AppException.conflict(
        ErrorCode.ATTEMPT_NOT_ACTIVE,
        'This attempt is being marked.',
      );
    if (this.expired(a)) {
      await this.queueMarking(a);
      throw AppException.blocked(
        ErrorCode.ATTEMPT_EXPIRED,
        'Time is up. Your report was submitted for marking.',
      );
    }
    const { count } = await this.prisma.examAttempt.updateMany({
      where: {
        id,
        userId,
        status: 'active',
        // The answer is frozen while it is being marked.
        OR: [
          { markingStatus: { not: 'running' } },
          {
            markingStartedAt: { lt: new Date(Date.now() - MARKING_STALE_MS) },
          },
        ],
      },
      data: { text: dto.text, impression: dto.impression },
    });
    if (!count)
      throw AppException.conflict(
        ErrorCode.ATTEMPT_NOT_ACTIVE,
        'This attempt has already been submitted.',
      );
    const updated = await this.owned(userId, id);
    return {
      attempt: toAttemptView(updated),
      secondsLeft: secondsLeft(updated),
      serverNow: new Date().toISOString(),
    };
  }

  // ───────────── E5 submit ─────────────

  async submit(
    userId: string,
    id: string,
    dto: SubmitAttemptDto,
  ): Promise<SubmitAttemptResponse> {
    const a = await this.owned(userId, id);
    if (a.status === 'submitted') return this.submitted(a.id);

    const pastDeadline = Date.now() > a.deadlineAt.getTime();
    if (!dto.timedOut && !pastDeadline) {
      if (!dto.text.trim() && !dto.impression.trim())
        throw AppException.badRequest(
          'Write your report and clinical impression before submitting for marking.',
        );
      if (!dto.impression.trim())
        throw AppException.badRequest(
          'Add your clinical impression before submitting — it is marked separately.',
          {
            impression:
              'Add your clinical impression before submitting — it is marked separately.',
          },
        );
    }
    const outcome = await this.markAttempt(a.id, dto);
    if (outcome === 'busy') await this.waitForMarking(a.id);
    else if (outcome !== 'submitted') throw markingUnavailable();
    return this.submitted(a.id);
  }

  private async submitted(attemptId: string): Promise<SubmitAttemptResponse> {
    const a = await this.prisma.examAttempt.findUniqueOrThrow({
      where: { id: attemptId },
    });
    const report = await this.prisma.report.findUniqueOrThrow({
      where: { attemptId },
    });
    return { report: toReportView(report), attempt: toAttemptView(a) };
  }

  /** Another request is already marking this attempt: wait for its result, never start a second. */
  private async waitForMarking(attemptId: string): Promise<void> {
    const until = Date.now() + MAX_WAIT_MS;
    while (Date.now() < until) {
      await sleep(POLL_MS);
      const a = await this.prisma.examAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        select: { status: true, markingStatus: true, markingStartedAt: true },
      });
      if (a.status === 'submitted') return;
      if (!this.markingNow(a)) break;
    }
    throw markingUnavailable();
  }

  // ───────────── Marking ─────────────

  /**
   * Marks and closes an attempt exactly once: claim → AI (outside any transaction) → store.
   * Without `dto` (background) it uses the last autosaved answer. If the AI fails, the attempt and
   * its answer are kept and can be submitted again; no other token is used.
   */
  async markAttempt(
    attemptId: string,
    dto?: SubmitAttemptDto,
  ): Promise<MarkOutcome> {
    const claim = await this.claim(attemptId, dto);
    if (claim.state !== 'claimed') return claim.state;
    const a = claim.attempt;
    const mine = {
      id: a.id,
      status: 'active' as const,
      markingStatus: 'running' as const,
      markingStartedAt: a.markingStartedAt,
    };

    const c = await this.prisma.case.findUnique({ where: { id: a.caseId } });
    let result: Awaited<ReturnType<MarkingService['mark']>> | null = null;
    if (c) {
      try {
        result = await this.marking.mark(
          c,
          { mode: 'exam', text: a.text, impression: a.impression },
          { userId: a.userId, attemptId: a.id },
        );
      } catch (e) {
        this.logger.warn(`marking failed for ${a.id}: ${(e as Error).message}`);
        await this.prisma.examAttempt.updateMany({
          where: mine,
          data: { markingStatus: 'failed' },
        });
        // Time is up: keep trying in the background even if the student never comes back.
        if (this.expired(a)) await this.queueMarking(a);
        return 'failed';
      }
    }
    const feedback = result?.feedback;

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.examAttempt.updateMany({
        where: mine,
        data: {
          status: 'submitted',
          submittedAt: now,
          markingStatus: 'idle',
          markingStartedAt: null,
        },
      });
      // Our claim went stale and someone else took over.
      if (count !== 1) return 'busy';
      const report = await tx.report.create({
        data: {
          userId: a.userId,
          caseId: a.caseId,
          caseCode: c?.code ?? a.caseCode,
          caseTitle: c?.title ?? a.caseCode,
          region: c?.region ?? '',
          mode: 'exam',
          text: a.text,
          impression: a.impression,
          attemptId: a.id,
          startedAt: a.startedAt,
          submittedAt: now,
          timedOut: a.timedOut,
          score: feedback?.score ?? 0,
          engine: feedback?.engine ?? 'unavailable',
          feedback: json(
            feedback ?? {
              engine: 'unavailable',
              score: 0,
              grade: 'N',
              gradeLabel: 'Not yet competent',
              summary:
                'This case is no longer available, so the report could not be marked.',
              wordCount: 0,
              domains: [],
              termsUsed: [],
              termsMissed: [],
              discouraged: [],
              strengths: [],
              improvements: [],
              recommendedArticles: [],
              whyItMatters: null,
            },
          ),
        },
      });
      await tx.examAttempt.update({
        where: { id: a.id },
        data: { reportId: report.id },
      });
      await tx.aiRun.updateMany({
        where: { attemptId: a.id },
        data: { reportId: report.id },
      });
      return 'submitted';
    });
  }

  /** Transaction 1: lock the row, choose and save the final answer, mark it as running. */
  private claim(attemptId: string, dto?: SubmitAttemptDto): Promise<Claim> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM exam_attempts WHERE id = ${attemptId} FOR UPDATE`;
      const a = await tx.examAttempt.findUnique({ where: { id: attemptId } });
      if (!a) return { state: 'gone' };
      if (a.status === 'submitted') return { state: 'submitted' };
      if (this.markingNow(a)) return { state: 'busy' };
      const attempt = await tx.examAttempt.update({
        where: { id: a.id },
        data: {
          ...this.finalAnswer(a, dto),
          markingStatus: 'running',
          markingStartedAt: new Date(),
        },
      });
      return { state: 'claimed', attempt };
    });
  }

  /** The server clock decides: up to 10 s after the deadline the request counts, then the autosave. */
  private finalAnswer(a: ExamAttempt, dto?: SubmitAttemptDto): Answer {
    if (dto && !this.expired(a))
      return {
        text: dto.text,
        impression: dto.impression,
        timedOut: dto.timedOut || Date.now() > a.deadlineAt.getTime(),
      };
    return {
      text: a.text,
      impression: a.impression,
      // Submitted in time but marking failed: a later retry is not a time-out.
      timedOut: a.markingStatus === 'idle' ? true : a.timedOut,
    };
  }

  /** Lets attempts whose marking failed for good be queued again after a day. */
  async forgetOldFailures() {
    await this.queue.clean(86_400_000, 500, 'failed');
  }

  /** Queues every attempt whose time (plus grace) has run out. Runs on list and every 2 minutes. */
  async queueExpired(where: { userId?: string } = {}): Promise<number> {
    const stale = await this.prisma.examAttempt.findMany({
      where: {
        ...where,
        status: 'active',
        deadlineAt: { lt: new Date(Date.now() - GRACE_MS) },
      },
      select: { id: true, deadlineAt: true },
      orderBy: { deadlineAt: 'asc' },
      take: 500,
    });
    await Promise.all(stale.map((a) => this.queueMarking(a)));
    return stale.length;
  }

  /**
   * One job per attempt (`jobId`), due just after the deadline. Adding it again is a no-op while it
   * is waiting, running, or kept after its last failed try; after a day it can be queued again.
   */
  private async queueMarking(a: Pick<ExamAttempt, 'id' | 'deadlineAt'>) {
    try {
      await this.queue.add(
        'finalize',
        { attemptId: a.id },
        {
          jobId: `attempt-${a.id}`,
          delay: Math.max(
            0,
            a.deadlineAt.getTime() + GRACE_MS + 1_000 - Date.now(),
          ),
          attempts: MARKING_RETRY_MS.length + 1,
          backoff: { type: 'marking' },
          removeOnComplete: true,
          removeOnFail: false, // cleaned up by the sweep after a day
        },
      );
    } catch (e) {
      // The periodic sweep still picks it up.
      this.logger.warn(
        `could not queue marking for ${a.id}: ${(e as Error).message}`,
      );
    }
  }
}
