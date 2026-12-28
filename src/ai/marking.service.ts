import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Case } from '@prisma/client';
import { AppException } from '../common/errors/app.exception';
import { ErrorCode } from '../common/errors/error-codes';
import type { AppConfig } from '../config/app-config';
import {
  countWords,
  discouragedTerms,
  normalise,
  reportDomains,
  splitReport,
  type FeedbackResult,
  type MarkingCase,
  type ReportContent,
  type ReportDomain,
} from '../modules/practice/marking/engine';
import { checklistOf } from '../modules/content/region-checklists';
import { checklistFor, sectionInfo } from '../modules/content/region-sections';
import { AiProvider } from './ai.provider';
import { AiService } from './ai.service';
import {
  DOMAINS,
  keyPointIds,
  markingJsonSchema,
  MarkingSchema,
  normaliseMarking,
  scoreMarking,
  validateMarking,
  type Marking,
  type Rubric,
} from './marking.schema';
import {
  markingCaseBlock,
  markingStudentBlock,
  MARKING_PROMPT_VERSION,
  MARKING_SYSTEM_PROMPT,
  type MarkingPromptCase,
} from './prompts/marking.prompt';

/** Stored with every report. Change it when the prompt or the formula changes. */
export const MARKING_ENGINE = 'ai-rubric-v2';

const TIMEOUT_MS = 40_000;
const MAX_CALLS = 2; // one retry

export type MarkableCase = Pick<
  Case,
  | 'id'
  | 'title'
  | 'region'
  | 'examination'
  | 'presentingQuestion'
  | 'patient'
  | 'goldStandard'
  | 'rubric'
  | 'acceptedTerminology'
  | 'relatedArticles'
  | 'whyItMatters'
>;

export interface MarkingResult {
  feedback: FeedbackResult;
  /** `ai_runs` rows to link to the report. */
  runIds: string[];
}

export const markingUnavailable = () =>
  new AppException(
    HttpStatus.SERVICE_UNAVAILABLE,
    ErrorCode.MARKING_UNAVAILABLE,
    "We couldn't mark your report just now. Your work is saved. Please try again in a minute.",
  );

/** The student must not be able to close our data tags early. */
const untag = (s: string) =>
  s.replace(/<\/?\s*(student_report|clinical_impression)[^>]*>/gi, ' ');

/** Splits a submission into what the AI sees and what its quotes are checked against. */
export function studentInput(content: ReportContent) {
  if (content.mode === 'exam') {
    const report = untag(content.text ?? '');
    // An "Impression:" / "Conclusion:" heading inside the REPORT also counts as the impression.
    const inReport = splitReport(report).sections.impression ?? '';
    const impression = [inReport, untag(content.impression ?? '')]
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n');
    return {
      report,
      impression,
      all: `${report}\n${impression}`,
      // The AI decides whether the other five sections were addressed.
      written: { impression: impression.length > 0 } as Partial<
        Record<ReportDomain, boolean>
      >,
    };
  }
  const section = (d: ReportDomain) =>
    untag(content.sections?.[d] ?? '').trim();
  const impression = section('impression');
  return {
    report: DOMAINS.filter((d) => d !== 'impression')
      .map((d) => `[${d}] ${section(d)}`)
      .join('\n'),
    impression,
    all: DOMAINS.map(section).join('\n'),
    written: Object.fromEntries(
      DOMAINS.map((d) => [d, section(d).length > 0]),
    ) as Record<ReportDomain, boolean>,
  };
}

const emptyMarking = (rubric: Rubric): Marking => ({
  keyPoints: keyPointIds(rubric).map((id) => ({
    id,
    status: 'missing',
    evidence: '',
    note: '',
  })),
  sections: DOMAINS.map((key) => ({
    key,
    addressed: false,
    quality: '0',
    comment: '',
  })),
  incorrectStatements: [],
  termsUsed: [],
  summary: 'No report content was submitted, so no marks could be awarded.',
});

/** The AI sometimes puts its own quote marks around a quote; ours are added on display. */
const bareQuote = (quote: string) =>
  quote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');

/** Turns a checked AI marking into the object the feedback page renders. */
export function buildFeedback(
  marking: Marking,
  c: MarkingCase & { region: string },
  input: ReturnType<typeof studentInput>,
  rawText: string,
  cap: number,
): FeedbackResult {
  const result = scoreMarking(marking, c.rubric, input.written, cap);
  const domains: FeedbackResult['domains'] = result.domains.map((d) => {
    const { title, tip, article } = sectionInfo(c.region, d.key);
    const covered = d.points.filter((p) => p.status === 'covered');
    const missed = d.points.filter((p) => p.status !== 'covered');
    const improve = missed.map(
      (p) => p.note.trim() || `Not yet reported: ${p.label}`,
    );
    if (!d.addressed)
      improve.push(`The ${title.toLowerCase()} section was left blank`);
    return {
      key: d.key,
      title,
      score: d.score,
      max: d.max,
      percent: d.percent,
      rating: d.rating as FeedbackResult['domains'][number]['rating'],
      comment: d.addressed
        ? d.section.comment.trim() || tip
        : `This section was not addressed. ${tip}`,
      covered: covered.map((p) => p.label),
      missed: missed.map((p) => p.label),
      didWell: covered.map((p) => `Reported: ${p.label}`),
      improve,
      suggestion: tip,
      nextStep:
        missed.length || !d.addressed
          ? `Re-read the ${title} section of the reference report, then practise it on your next case.`
          : 'Keep this standard on your next case.',
      article,
      // The client's checklist for this section. Advice only: it never affects the score.
      checklist: checklistFor(c.region, d.key),
    };
  });

  const termsUsed = c.acceptedTerminology.filter((t) =>
    marking.termsUsed.some((u) => u.toLowerCase() === t.toLowerCase()),
  );
  const termsMissed = c.acceptedTerminology.filter(
    (t) => !termsUsed.includes(t),
  );
  const lowered = ` ${normalise(rawText)} `;
  const discouraged = discouragedTerms.filter((t) =>
    lowered.includes(` ${t} `),
  );

  const ranked = [...domains].sort((a, b) => b.percent - a.percent);
  const strengths = [
    ...ranked
      .filter((d) => d.percent >= 70)
      .slice(0, 3)
      .map(
        (d) => `${d.title}: ${d.rating.toLowerCase()} (${d.score}/${d.max})`,
      ),
    ...domains.flatMap((d) => d.covered.map((p) => `Identified ${p}`)),
  ];

  const byLoss = [...result.domains].sort(
    (a, b) => b.max - b.score - (a.max - a.score),
  );
  const pointsWith = (...statuses: string[]) =>
    byLoss.flatMap((d) =>
      d.points
        .filter((p) => statuses.includes(p.status))
        .map(
          (p) =>
            `${sectionInfo(c.region, d.key).title}: ${p.note.trim() || p.label}`,
        ),
    );
  const improvements = [
    ...marking.incorrectStatements.map(
      (s) => `“${bareQuote(s.quote)}” — ${s.why}`,
    ),
    ...pointsWith('contradicted'),
    ...pointsWith('missing', 'partial'),
  ];

  const articles = new Set<string>();
  [...ranked]
    .reverse()
    .filter((d) => d.percent < 70)
    .slice(0, 2)
    .forEach((d) => articles.add(d.article));
  if (termsMissed.length > termsUsed.length || discouraged.length)
    articles.add('precise-language');
  c.relatedArticles.forEach((slug) => articles.add(slug));

  const pathologyMissed = domains.some(
    (d) => (d.key === 'bones' || d.key === 'softTissues') && d.percent < 50,
  );
  return {
    engine: MARKING_ENGINE,
    score: result.score,
    grade: result.grade as FeedbackResult['grade'],
    gradeLabel: result.gradeLabel,
    summary: marking.summary.trim(),
    wordCount: countWords(rawText),
    domains,
    termsUsed,
    termsMissed,
    discouraged,
    strengths: [...new Set(strengths)].slice(0, 5),
    improvements: [...new Set(improvements)].slice(0, 5),
    recommendedArticles: [...articles].slice(0, 3),
    whyItMatters: pathologyMissed ? c.whyItMatters : null,
  };
}

/** Prompt → AI → check → score → FeedbackResult. The AI judges; this service does the arithmetic. */
@Injectable()
export class MarkingService {
  private readonly logger = new Logger(MarkingService.name);
  private readonly enabled: boolean;
  private readonly cap: number;

  constructor(
    private readonly provider: AiProvider,
    private readonly ai: AiService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.enabled = config.get('AI_MARKING_ENABLED', { infer: true });
    this.cap = config.get('MARKING_MAIN_FINDING_CAP', { infer: true });
    if (!this.available)
      this.logger.error(
        'AI marking is off (AI_MARKING_ENABLED / OPENAI_API_KEY): report submissions will return 503',
      );
  }

  get available() {
    return this.enabled && this.provider.configured;
  }

  /**
   * Marks one report. Slow (up to about 80 s), so never call it inside a database transaction.
   * Throws 503 MARKING_UNAVAILABLE when there is no trustworthy result: a mark is never invented.
   */
  async mark(
    c: MarkableCase,
    content: ReportContent,
    who: { userId: string; attemptId?: string },
  ): Promise<MarkingResult> {
    const markingCase: MarkingCase & { region: string } = {
      region: c.region,
      rubric: c.rubric as unknown as Rubric,
      acceptedTerminology: c.acceptedTerminology,
      relatedArticles: c.relatedArticles,
      whyItMatters: c.whyItMatters as unknown as MarkingCase['whyItMatters'],
    };
    const { rubric } = markingCase;
    const input = studentInput(content);
    const rawText =
      content.mode === 'exam'
        ? [content.text ?? '', content.impression ?? ''].join('\n')
        : reportDomains.map((d) => content.sections?.[d.key] ?? '').join('\n');

    if (!input.all.trim())
      return {
        feedback: buildFeedback(
          emptyMarking(rubric),
          markingCase,
          input,
          rawText,
          this.cap,
        ),
        runIds: [],
      };
    if (!this.available) throw markingUnavailable();

    const caseBlock = markingCaseBlock({
      ...c,
      patient: (c.patient ?? {}) as MarkingPromptCase['patient'],
      goldStandard:
        c.goldStandard as unknown as MarkingPromptCase['goldStandard'],
      rubric,
      sectionTitles: Object.fromEntries(
        DOMAINS.map((d) => [d, sectionInfo(c.region, d).title]),
      ) as Record<ReportDomain, string>,
      wording: checklistOf(c.region)?.wording ?? [],
    });
    const schema = markingJsonSchema(rubric, c.acceptedTerminology);
    const runIds: string[] = [];
    let problems: string[] = [];
    for (let call = 1; call <= MAX_CALLS; call++) {
      const res = await this.ai.run<Marking>({
        kind: 'marking',
        promptVersion: MARKING_PROMPT_VERSION,
        caseId: c.id,
        attemptId: who.attemptId,
        output: MarkingSchema,
        check: (m) =>
          validateMarking(normaliseMarking(m, input), rubric, input),
        request: {
          model: this.provider.markingModel,
          system: MARKING_SYSTEM_PROMPT,
          caseBlock,
          userBlock: markingStudentBlock({
            mode: content.mode,
            report: input.report,
            impression: input.impression,
            problems,
          }),
          schemaName: 'report_marking',
          schema,
          effort: 'medium',
          maxOutputTokens: 16_000,
          timeoutMs: TIMEOUT_MS,
          userId: who.userId,
        },
      });
      if (res.runId) runIds.push(res.runId);
      if (res.ok)
        return {
          feedback: buildFeedback(
            normaliseMarking(res.output, input),
            markingCase,
            input,
            rawText,
            this.cap,
          ),
          runIds,
        };
      if (!res.retryable) break;
      problems = res.problems;
    }
    throw markingUnavailable();
  }
}
