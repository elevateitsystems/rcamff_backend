import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { EntitlementsService } from '../billing/entitlements.service';
import type {
  GoldStandardView,
  ProgressResponse,
  ReportView,
  SubmitCoachReportDto,
} from './dto/practice.dto';
import { assessReport } from './marking/engine';
import {
  cleanSections,
  hasText,
  json,
  toMarkingCase,
  toReportView,
} from './practice.mappers';
import {
  recommendNextCase,
  summariseProgress,
  type ProgressReport,
} from './progress';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /**
   * R1 — validate → idempotency → coachBlocker → mark → store → delete the draft.
   * Returns `created: false` when the same draft / Idempotency-Key was already submitted.
   */
  async submitCoach(
    userId: string,
    dto: SubmitCoachReportDto,
    idempotencyKey?: string,
  ): Promise<{ report: ReportView; created: boolean }> {
    const sections = cleanSections(dto.sections);
    const clientKey = dto.draftId
      ? `draft:${dto.draftId}`
      : idempotencyKey
        ? `key:${idempotencyKey.slice(0, 90)}`
        : null;

    if (clientKey) {
      const existing = await this.prisma.report.findUnique({
        where: { userId_clientKey: { userId, clientKey } },
      });
      if (existing) return { report: toReportView(existing), created: false };
    }
    if (!hasText(sections))
      throw AppException.badRequest(
        'Complete at least one section before submitting for feedback.',
      );

    const c = await this.prisma.case.findFirst({
      where: { id: dto.caseId, status: 'published' },
    });
    if (!c) throw AppException.notFound('Case not found.');
    if (!c.modes.includes('coach'))
      throw AppException.blocked(
        ErrorCode.CASE_LOCKED,
        "Coach Mode isn't available for this case.",
      );

    const [ent, previousCoach, draft] = await Promise.all([
      this.entitlements.forUser(userId),
      this.prisma.report.count({
        where: { userId, caseId: c.id, mode: 'coach' },
      }),
      dto.draftId
        ? this.prisma.coachDraft.findFirst({
            where: { id: dto.draftId, userId, caseId: c.id },
          })
        : null,
    ]);
    const blocker = EntitlementsService.coachBlocker(ent, c, previousCoach > 0);
    if (blocker)
      throw new AppException(
        blocker.code === 'CASE_LOCKED'
          ? HttpStatus.FORBIDDEN
          : HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode[blocker.code],
        blocker.message,
      );

    const feedback = assessReport(toMarkingCase(c), {
      mode: 'coach',
      sections,
    });
    try {
      const report = await this.prisma.$transaction(async (tx) => {
        const r = await tx.report.create({
          data: {
            userId,
            caseId: c.id,
            caseCode: c.code,
            caseTitle: c.title,
            region: c.region,
            mode: 'coach',
            sections: json(sections),
            clientKey,
            startedAt: draft?.createdAt ?? null,
            score: feedback.score,
            engine: feedback.engine,
            feedback: json(feedback),
          },
        });
        if (draft)
          await tx.coachDraft.deleteMany({ where: { id: draft.id, userId } });
        return r;
      });
      return { report: toReportView(report), created: true };
    } catch (e) {
      // Two identical submits raced: return the one that won.
      if (
        clientKey &&
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const existing = await this.prisma.report.findUniqueOrThrow({
          where: { userId_clientKey: { userId, clientKey } },
        });
        return { report: toReportView(existing), created: false };
      }
      throw e;
    }
  }

  async list(userId: string): Promise<ReportView[]> {
    const reports = await this.prisma.report.findMany({
      where: { userId },
      orderBy: { submittedAt: 'desc' },
      take: 1000,
    });
    return reports.map(toReportView);
  }

  /** R3 — owner only; includes the Gold Standard (the user has, by definition, submitted for this case). */
  async get(userId: string, id: string): Promise<ReportView> {
    const report = await this.prisma.report.findFirst({
      where: { id, userId },
    });
    if (!report) throw AppException.notFound('Report not found.');
    const c = await this.prisma.case.findUnique({
      where: { id: report.caseId },
      select: { goldStandard: true },
    });
    return {
      ...toReportView(report),
      ...(c
        ? { goldStandard: c.goldStandard as unknown as GoldStandardView }
        : {}),
    };
  }

  /** R4 — ProgressSummary computed on the server, plus the recommended next case. */
  async progress(userId: string): Promise<ProgressResponse> {
    const [reports, cases, ent] = await Promise.all([
      this.prisma.report.findMany({
        where: { userId },
        select: {
          caseId: true,
          region: true,
          mode: true,
          submittedAt: true,
          score: true,
          feedback: true,
        },
      }),
      this.prisma.case.findMany({
        where: { status: 'published' },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, region: true, access: true },
      }),
      this.entitlements.forUser(userId),
    ]);
    const rows: ProgressReport[] = reports.map((r) => ({
      caseId: r.caseId,
      region: r.region,
      mode: r.mode,
      submittedAt: r.submittedAt.toISOString(),
      score: r.score,
      domains: (
        (r.feedback as { domains?: ProgressReport['domains'] })?.domains ?? []
      ).map((d) => ({ key: d.key, percent: d.percent })),
    }));
    const summary = summariseProgress(rows);
    const next = recommendNextCase(
      cases,
      rows,
      (c) => !EntitlementsService.caseLocked(ent, c),
      summary.regions[0]?.region,
    );
    return { ...summary, recommendedCaseId: next?.id ?? null };
  }
}
