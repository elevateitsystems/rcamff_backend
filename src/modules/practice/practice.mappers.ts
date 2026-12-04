import type {
  Case,
  CoachDraft,
  ExamAttempt,
  Prisma,
  Report,
} from '@prisma/client';
import { REPORT_DOMAINS } from '../content/content.constants';
import type { ReportSectionsDto } from '../content/dto/case.dto';
import type {
  AttemptView,
  DraftView,
  FeedbackView,
  ReportView,
} from './dto/practice.dto';
import type { MarkingCase } from './marking/engine';

/** Keeps only the six known sections (as strings). */
export function cleanSections(
  s: ReportSectionsDto | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of REPORT_DOMAINS) {
    const v = s?.[key];
    if (typeof v === 'string') out[key] = v;
  }
  return out;
}

export const hasText = (s: Record<string, string>) =>
  Object.values(s).some((v) => v.trim().length > 0);

export const toMarkingCase = (
  c: Pick<
    Case,
    'rubric' | 'acceptedTerminology' | 'relatedArticles' | 'whyItMatters'
  >,
): MarkingCase => ({
  rubric: c.rubric as unknown as MarkingCase['rubric'],
  acceptedTerminology: c.acceptedTerminology,
  relatedArticles: c.relatedArticles,
  whyItMatters: c.whyItMatters as unknown as MarkingCase['whyItMatters'],
});

export const toDraftView = (d: CoachDraft): DraftView => ({
  id: d.id,
  caseId: d.caseId,
  mode: 'coach',
  sections: d.sections as ReportSectionsDto,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

export const toReportView = (r: Report): ReportView => ({
  id: r.id,
  caseId: r.caseId,
  caseCode: r.caseCode,
  caseTitle: r.caseTitle,
  region: r.region,
  mode: r.mode,
  sections: (r.sections as ReportSectionsDto | null) ?? null,
  text: r.text,
  impression: r.impression,
  attemptId: r.attemptId,
  startedAt: r.startedAt?.toISOString() ?? null,
  submittedAt: r.submittedAt.toISOString(),
  timedOut: r.timedOut,
  feedback: r.feedback as unknown as FeedbackView,
});

export const toAttemptView = (a: ExamAttempt): AttemptView => ({
  id: a.id,
  caseId: a.caseId,
  status: a.status,
  startedAt: a.startedAt.toISOString(),
  durationSeconds: a.durationSeconds,
  text: a.text,
  impression: a.impression,
  reportId: a.reportId,
  submittedAt: a.submittedAt?.toISOString() ?? null,
  timedOut: a.timedOut,
});

export const secondsLeft = (
  a: Pick<ExamAttempt, 'deadlineAt'>,
  now = Date.now(),
) => Math.max(0, Math.round((a.deadlineAt.getTime() - now) / 1000));

export const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
