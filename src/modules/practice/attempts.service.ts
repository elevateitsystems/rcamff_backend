import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Prisma, type AttemptStatus, type ExamAttempt } from '@prisma/client';
import { Queue } from 'bullmq';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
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
import { assessReport } from './marking/engine';
import {
  json,
  secondsLeft,
  toAttemptView,
  toMarkingCase,
  toReportView,
} from './practice.mappers';

/** Network latency allowance after the deadline (owner decision: 10 s). */
export const GRACE_MS = 10_000;
export const EXAM_EXPIRY_QUEUE = 'exam-expiry';

const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class AttemptsService {
  private readonly logger = new Logger(AttemptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    @InjectQueue(EXAM_EXPIRY_QUEUE) private readonly queue: Queue,
  ) {}

  private expired(a: Pick<ExamAttempt, 'deadlineAt'>, now = Date.now()) {
    return now > a.deadlineAt.getTime() + GRACE_MS;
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
      if (!this.expired(active)) return this.response(active, false);
      await this.finalize(active.id); // time ran out while away: submit it, then start fresh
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

    await this.scheduleExpiry(attempt);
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
    await this.finalizeExpiredFor(userId);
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
    let a = await this.owned(userId, id);
    if (a.status === 'active' && this.expired(a)) {
      await this.finalize(a.id);
      a = await this.owned(userId, id);
    }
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
    if (this.expired(a)) {
      await this.finalize(a.id);
      throw AppException.blocked(
        ErrorCode.ATTEMPT_EXPIRED,
        'Time is up. Your report was submitted for marking.',
      );
    }
    const { count } = await this.prisma.examAttempt.updateMany({
      where: { id, userId, status: 'active' },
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

    const late = this.expired(a);
    const timedOut =
      dto.timedOut || late || Date.now() > a.deadlineAt.getTime();
    // After the grace period only the last autosaved answer counts.
    const text = late ? a.text : dto.text;
    const impression = late ? a.impression : dto.impression;

    if (!timedOut) {
      if (!text.trim() && !impression.trim())
        throw AppException.badRequest(
          'Write your report and clinical impression before submitting for marking.',
        );
      if (!impression.trim())
        throw AppException.badRequest(
          'Add your clinical impression before submitting — it is marked separately.',
          {
            impression:
              'Add your clinical impression before submitting — it is marked separately.',
          },
        );
    }
    await this.finalize(a.id, { text, impression, timedOut });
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

  /**
   * Marks and closes an attempt exactly once (claimed with `updateMany … status: active`).
   * Without `override` it uses the last autosaved answer and records a time-out (auto-submit).
   */
  async finalize(
    attemptId: string,
    override?: { text: string; impression: string; timedOut: boolean },
  ): Promise<boolean> {
    const a = await this.prisma.examAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!a || a.status !== 'active') return false;
    const text = override?.text ?? a.text;
    const impression = override?.impression ?? a.impression;
    const timedOut = override?.timedOut ?? true;

    const c = await this.prisma.case.findUnique({ where: { id: a.caseId } });
    const feedback = c
      ? assessReport(toMarkingCase(c), { mode: 'exam', text, impression })
      : null;

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.examAttempt.updateMany({
        where: { id: a.id, status: 'active' },
        data: {
          status: 'submitted',
          submittedAt: now,
          timedOut,
          text,
          impression,
        },
      });
      if (count !== 1) return false;
      const report = await tx.report.create({
        data: {
          userId: a.userId,
          caseId: a.caseId,
          caseCode: c?.code ?? a.caseCode,
          caseTitle: c?.title ?? a.caseCode,
          region: c?.region ?? '',
          mode: 'exam',
          text,
          impression,
          attemptId: a.id,
          startedAt: a.startedAt,
          submittedAt: now,
          timedOut,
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
      return true;
    });
  }

  /** Auto-submits this user's attempts whose time (plus grace) has run out. */
  async finalizeExpiredFor(userId: string) {
    const stale = await this.prisma.examAttempt.findMany({
      where: {
        userId,
        status: 'active',
        deadlineAt: { lt: new Date(Date.now() - GRACE_MS) },
      },
      select: { id: true },
    });
    for (const s of stale) await this.finalize(s.id);
  }

  /** Safety-net sweep across all users (runs every few minutes). */
  async finalizeAllExpired(): Promise<number> {
    const stale = await this.prisma.examAttempt.findMany({
      where: {
        status: 'active',
        deadlineAt: { lt: new Date(Date.now() - GRACE_MS) },
      },
      select: { id: true },
      take: 500,
    });
    let n = 0;
    for (const s of stale) if (await this.finalize(s.id)) n++;
    return n;
  }

  private async scheduleExpiry(a: ExamAttempt) {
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
          attempts: 5,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: 500,
        },
      );
    } catch (e) {
      // The periodic sweep and lazy checks still finalize it.
      this.logger.warn(
        `could not schedule expiry for ${a.id}: ${(e as Error).message}`,
      );
    }
  }
}
