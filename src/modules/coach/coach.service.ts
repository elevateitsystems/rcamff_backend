import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { z } from 'zod';
import { AiProvider } from '../../ai/ai.provider';
import { AiService } from '../../ai/ai.service';
import {
  COACH_PROMPT_VERSION,
  COACH_SYSTEM_PROMPT,
  coachCaseBlock,
  coachStudentBlock,
  type CoachPromptInput,
} from '../../ai/prompts/coach.prompt';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { REDIS } from '../../common/redis/redis.module';
import type { AppConfig } from '../../config/app-config';
import { PrismaService } from '../../prisma/prisma.service';
import { isAdminRole, type AuthContext } from '../auth/auth.types';
import { EntitlementsService } from '../billing/entitlements.service';
import { checklistOf } from '../content/region-checklists';
import {
  checklistFor,
  FRACTURE_CHECKLIST,
  sectionInfo,
} from '../content/region-sections';
import type { ReportDomain } from '../practice/marking/engine';
import {
  articleSlugs,
  coachAnswer,
  coachAssist,
  coachCheck,
  coachRefusal,
  coachTerminology,
  diagnosisPattern,
  nextId,
  wordingFor,
  type CoachCase,
  type CoachMessage,
} from './coach.guide';
import {
  confirmPattern,
  leaksDiagnosis,
  writeForMePattern,
} from './coach.safety';
import type { CoachMessageView, CoachRequestDto } from './dto/coach.dto';

const TIMEOUT_MS = 15_000;
const HISTORY = 6;
/** Same allowance as Examiner auto-submit: the attempt is over once this has passed. */
const EXAM_GRACE_MS = 10_000;

const CoachReplySchema = z.object({
  kind: z.enum(['answer', 'refusal', 'check']),
  title: z.string(),
  text: z.string().trim().min(1),
  bullets: z.array(z.string()),
  articleSlugs: z.array(z.string()),
});
type CoachReply = z.infer<typeof CoachReplySchema>;

const replyJsonSchema = (kinds: string[], slugs: string[]) => ({
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'title', 'text', 'bullets', 'articleSlugs'],
  properties: {
    kind: { type: 'string', enum: kinds },
    title: { type: 'string', description: 'Short heading, max 60 characters' },
    text: { type: 'string', description: 'At most 80 words' },
    bullets: {
      type: 'array',
      description: '0–5 short items',
      items: { type: 'string' },
    },
    articleSlugs: {
      type: 'array',
      description: 'Only articles that help with this question; may be empty',
      items: slugs.length
        ? { type: 'string', enum: slugs }
        : { type: 'string' },
    },
  },
});

interface Article {
  slug: string;
  title: string;
  teachingFocus: string;
}

@Injectable()
export class CoachService {
  private readonly logger = new Logger(CoachService.name);
  private readonly enabled: boolean;
  private readonly dailyLimit: number;
  private readonly minuteLimit: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly provider: AiProvider,
    private readonly ai: AiService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.enabled = config.get('AI_COACH_ENABLED', { infer: true });
    this.dailyLimit = config.get('COACH_DAILY_LIMIT', { infer: true });
    this.minuteLimit = config.get('COACH_MINUTE_LIMIT', { infer: true });
  }

  /** X1 — one coaching step. Only for cases the student can open in Coach Mode. */
  async respond(
    auth: AuthContext,
    dto: CoachRequestDto,
  ): Promise<CoachMessageView> {
    const c = await this.prisma.case.findFirst({
      where: { id: dto.caseId, status: 'published' },
      select: {
        region: true,
        examination: true,
        modality: true,
        title: true,
        presentingQuestion: true,
        reportingTask: true,
        patient: true,
        views: true,
        coachHints: true,
        relatedArticles: true,
        modes: true,
        access: true,
        pathology: true, // only for the leak check — never sent to the AI
      },
    });
    if (!c) throw AppException.notFound('Case not found.');

    if (!isAdminRole(auth.role)) {
      if (!c.modes.includes('coach'))
        throw AppException.blocked(
          ErrorCode.COACH_NOT_AVAILABLE,
          "Coach Mode isn't available for this case.",
        );
      const ent = await this.entitlements.forUser(auth.userId);
      const blocker = EntitlementsService.coachBlocker(
        ent,
        { id: dto.caseId, access: c.access, modes: c.modes },
        false,
      );
      if (blocker)
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.CASE_LOCKED,
          blocker.message,
        );
      await this.assertNoExam(auth.userId);
    }

    const domain = dto.domain as ReportDomain;
    const guideCase: CoachCase = {
      region: c.region,
      coachHints: (c.coachHints ?? {}) as CoachCase['coachHints'],
      relatedArticles: c.relatedArticles,
    };
    const articles = await this.articles(guideCase, domain);
    const titleFor = (slug: string) =>
      articles.find((x) => x.slug === slug)?.title;
    const guide = (m: CoachMessage): CoachMessageView => ({
      ...m,
      source: 'guide',
    });

    switch (dto.kind) {
      case 'stage':
        return guide(coachAssist(guideCase, domain, dto.stage ?? 0, titleFor));
      case 'terminology':
        return guide(coachTerminology(c.region, domain));
      case 'check':
      case 'reply': {
        await this.takeMinuteSlot(auth.userId);
        const mode = dto.kind;
        const input = (
          (mode === 'check' ? dto.sectionText : dto.question) ?? ''
        ).trim();
        const reply = await this.coach({
          userId: auth.userId,
          caseId: dto.caseId,
          c,
          guideCase,
          domain,
          mode,
          input,
          sectionText: mode === 'reply' ? dto.sectionText : undefined,
          articles,
          titleFor,
        });
        if (input)
          await this.remember(auth.userId, dto.caseId, mode, input, reply);
        return reply;
      }
    }
  }

  /** The coach must not help while the student is being examined, on this case or any other. */
  private async assertNoExam(userId: string) {
    const exam = await this.prisma.examAttempt.findFirst({
      where: {
        userId,
        status: 'active',
        deadlineAt: { gt: new Date(Date.now() - EXAM_GRACE_MS) },
      },
      select: { id: true },
    });
    if (exam)
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.COACH_NOT_AVAILABLE,
        "The coach isn't available while you have an Examiner attempt in progress.",
      );
  }

  /** Section check or free question: AI reply, or the built-in guide when the AI can't be used. */
  private async coach(q: {
    userId: string;
    caseId: string;
    c: {
      region: string;
      examination: string;
      modality: string;
      presentingQuestion: string;
      reportingTask: string;
      patient: unknown;
      views: unknown;
      pathology: string;
    };
    guideCase: CoachCase;
    domain: ReportDomain;
    mode: 'check' | 'reply';
    input: string;
    sectionText?: string;
    articles: Article[];
    titleFor: (slug: string) => string | undefined;
  }): Promise<CoachMessageView> {
    const { domain, guideCase, input, mode } = q;
    const section = sectionInfo(q.c.region, domain);
    const sheet = checklistOf(q.c.region);
    const fallback = (): CoachMessageView => ({
      ...(mode === 'check'
        ? coachCheck(guideCase.region, domain, input)
        : coachAnswer(guideCase, domain, input, q.titleFor)),
      source: 'guide',
    });
    if (!input) return fallback();
    // Requests for the answer or for report text are refused without asking the AI.
    if (
      mode === 'reply' &&
      [diagnosisPattern, writeForMePattern, confirmPattern].some((p) =>
        p.test(input),
      )
    )
      return { ...coachRefusal(guideCase, domain), source: 'guide' };
    if (
      !this.enabled ||
      !this.provider.configured ||
      !(await this.takeDailyBudget(q.userId))
    )
      return fallback();

    const history = await this.prisma.coachMessage.findMany({
      where: { userId: q.userId, caseId: q.caseId, domain },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: HISTORY,
      select: { role: true, text: true },
    });
    const slugs = q.articles.map((a) => a.slug);
    const plain = (s: string) =>
      s
        .replace(/^check:\s*/i, '')
        .replace(/[.\s]+$/, '')
        .trim()
        .toLowerCase();
    const method = new Set(
      [...checklistFor(q.c.region, domain), ...(sheet?.dontForget ?? [])].map(
        plain,
      ),
    );
    const result = await this.ai.run<CoachReply>({
      kind: 'coach',
      promptVersion: COACH_PROMPT_VERSION,
      caseId: q.caseId,
      output: CoachReplySchema,
      check: (r) =>
        leaksDiagnosis(
          // A checklist line repeated word for word is general method, the same on every case.
          [r.title, r.text, ...r.bullets.filter((b) => !method.has(plain(b)))],
          q.c.pathology,
        )
          ? ['reply names a finding of this case']
          : [],
      request: {
        model: this.provider.coachModel,
        system: COACH_SYSTEM_PROMPT,
        caseBlock: coachCaseBlock({
          region: q.c.region,
          examination: q.c.examination,
          modality: q.c.modality,
          presentingQuestion: q.c.presentingQuestion,
          reportingTask: q.c.reportingTask,
          patient: (q.c.patient ?? {}) as CoachPromptInput['patient'],
          views: Array.isArray(q.c.views)
            ? (q.c.views as { label?: string }[])
                .map((v) => v.label ?? '')
                .filter(Boolean)
            : [],
          section: section.title,
          method: section.explanation,
          guidingQuestion: section.question,
          checklist: checklistFor(q.c.region, domain),
          terminology: section.terms,
          dontForget: sheet?.dontForget ?? [],
          measurements: sheet?.measurements ?? [],
          wording: wordingFor(q.c.region),
          describingFractures: domain === 'bones' ? FRACTURE_CHECKLIST : [],
          hints: guideCase.coachHints[domain] ?? [],
          articles: q.articles,
        }),
        userBlock: coachStudentBlock({
          mode,
          text: input,
          sectionText: q.sectionText,
          history: history.reverse(),
        }),
        schemaName: 'coach_reply',
        schema: replyJsonSchema(
          mode === 'check' ? ['check'] : ['answer', 'refusal'],
          slugs,
        ),
        effort: 'low',
        maxOutputTokens: 2_000,
        timeoutMs: TIMEOUT_MS,
        userId: q.userId,
      },
    });
    if (!result.ok) return fallback();

    const r = result.output;
    const bullets = r.bullets
      .map((b) => b.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 5);
    const links = [...new Set(r.articleSlugs)]
      .filter((slug) => slugs.includes(slug))
      .slice(0, 3)
      .map((slug) => ({
        label: q.titleFor(slug)!,
        href: `/knowledge-base/${slug}`,
      }));
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind:
        mode === 'check'
          ? 'check'
          : r.kind === 'refusal'
            ? 'refusal'
            : 'answer',
      title:
        mode === 'check'
          ? `Section check · ${section.title}`
          : r.title.trim().slice(0, 80) || `${section.title} · ${q.c.region}`,
      text: r.text.slice(0, 1200),
      ...(bullets.length ? { bullets } : {}),
      ...(links.length ? { links } : {}),
      source: 'ai',
    };
  }

  /** Articles the coach may link to: this section's, this case's and the two on report writing. */
  private async articles(
    c: CoachCase,
    domain: ReportDomain,
  ): Promise<Article[]> {
    const slugs = [
      ...new Set([
        ...articleSlugs(c, domain),
        ...c.relatedArticles,
        'precise-language',
        'clear-impression',
      ]),
    ];
    const rows = await this.prisma.kbArticle.findMany({
      where: { slug: { in: slugs }, status: 'published' },
      select: { slug: true, title: true, ai: true },
    });
    return rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      teachingFocus:
        (r.ai as { teachingFocus?: string } | null)?.teachingFocus ?? '',
    }));
  }

  /** Stores the exchange so the next reply can refer to it. Never breaks the reply itself. */
  private async remember(
    userId: string,
    caseId: string,
    mode: 'check' | 'reply',
    input: string,
    reply: CoachMessageView,
  ) {
    const now = Date.now();
    const base = { userId, caseId, domain: reply.domain };
    try {
      await this.prisma.coachMessage.createMany({
        data: [
          {
            ...base,
            role: 'student',
            kind: mode,
            text: input,
            createdAt: new Date(now),
          },
          {
            ...base,
            role: 'coach',
            kind: reply.kind,
            source: reply.source,
            text: [reply.text, ...(reply.bullets ?? []).map((b) => `- ${b}`)]
              .join('\n')
              .slice(0, 3000),
            createdAt: new Date(now + 1), // keeps the pair in order
          },
        ],
      });
    } catch (e) {
      this.logger.warn(`coach message not stored: ${(e as Error).message}`);
    }
  }

  private async count(key: string, ttlSeconds: number): Promise<number> {
    const used = await this.redis.incr(key);
    if (used === 1) await this.redis.expire(key, ttlSeconds);
    return used;
  }

  /** Per student, not per IP: a whole class can share one campus address. */
  private async takeMinuteSlot(userId: string) {
    const minute = Math.floor(Date.now() / 60_000);
    const used = await this.count(`wxr:coach:${userId}:m${minute}`, 120);
    if (used > this.minuteLimit)
      throw AppException.rateLimited(
        'Please wait a moment before asking the coach again.',
      );
  }

  /** Daily AI budget; over the limit the built-in guide answers instead. */
  private async takeDailyBudget(userId: string): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    return (
      (await this.count(`wxr:coach:${userId}:${day}`, 2 * 86_400)) <=
      this.dailyLimit
    );
  }
}
