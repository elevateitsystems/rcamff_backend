import type {
  Case,
  GlossaryTerm,
  KbArticle,
  Prisma,
  Testimonial,
  ToolkitResource,
  Faculty,
} from '@prisma/client';
import type {
  AdminCaseDto,
  AttributionDto,
  CaseInputDto,
  StudentCaseDto,
} from './dto/case.dto';
import type {
  AdminGlossaryTermDto,
  AdminKbArticleDto,
  AdminTestimonialDto,
  AdminToolkitResourceDto,
  GlossaryTermInputDto,
  KbArticleDto,
  KbArticleInputDto,
  TestimonialInputDto,
  ToolkitResourceInputDto,
} from './dto/learning-content.dto';

import { reportSectionViews } from './region-sections';

type Json = Prisma.InputJsonValue;
const json = (v: unknown) => JSON.parse(JSON.stringify(v ?? null)) as Json;

// ───────────────────────── Cases ─────────────────────────

export function caseInputToData(dto: CaseInputDto) {
  return {
    code: dto.code,
    title: dto.title,
    subtitle: dto.subtitle,
    region: dto.region,
    modality: dto.modality ?? 'X-Ray',
    examination: dto.examination ?? '',
    pathology: dto.pathology ?? '',
    difficulty: dto.difficulty,
    caseType: dto.views.length > 1 ? 'series' : 'single',
    views: json(
      dto.views.map((v) =>
        v.image ? { label: v.label, image: v.image } : { label: v.label },
      ),
    ),
    access: dto.access,
    modes: dto.modes,
    examMinutes: dto.examMinutes,
    averageCompletionMinutes: dto.averageCompletionMinutes,
    targetProfessions: dto.targetProfessions,
    presentingQuestion: dto.presentingQuestion,
    reportingTask: dto.reportingTask ?? '',
    learningObjectives: dto.learningObjectives ?? [],
    patient: json(dto.patient),
    goldStandard: json(dto.goldStandard),
    rubric: json(dto.rubric),
    acceptedTerminology: dto.acceptedTerminology ?? [],
    coachHints: json(dto.coachHints ?? {}),
    relatedArticles: dto.relatedArticles ?? [],
    whyItMatters: json(dto.whyItMatters ?? {}),
    featured: dto.featured ?? false,
    contributorId: dto.contributorId ?? null,
    reviewerId: dto.reviewerId ?? null,
  } satisfies Omit<Prisma.CaseUncheckedCreateInput, 'id'>;
}

export function caseToAdmin(c: Case): AdminCaseDto {
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    subtitle: c.subtitle,
    region: c.region,
    modality: c.modality,
    examination: c.examination,
    pathology: c.pathology,
    difficulty: c.difficulty,
    caseType: c.caseType,
    views: c.views as unknown as AdminCaseDto['views'],
    access: c.access,
    modes: c.modes,
    examMinutes: c.examMinutes,
    averageCompletionMinutes: c.averageCompletionMinutes,
    targetProfessions: c.targetProfessions,
    presentingQuestion: c.presentingQuestion,
    reportingTask: c.reportingTask,
    learningObjectives: c.learningObjectives,
    patient: c.patient as unknown as AdminCaseDto['patient'],
    goldStandard: c.goldStandard as unknown as AdminCaseDto['goldStandard'],
    rubric: c.rubric as unknown as AdminCaseDto['rubric'],
    acceptedTerminology: c.acceptedTerminology,
    coachHints: c.coachHints as unknown as AdminCaseDto['coachHints'],
    relatedArticles: c.relatedArticles,
    whyItMatters: c.whyItMatters as unknown as AdminCaseDto['whyItMatters'],
    featured: c.featured,
    contributorId: c.contributorId,
    reviewerId: c.reviewerId,
    status: c.status,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export type AttributionUser = Pick<
  Faculty,
  'id' | 'name' | 'credentials' | 'designation' | 'founding'
>;
export const attributionSelect = {
  id: true,
  name: true,
  credentials: true,
  designation: true,
  founding: true,
} satisfies Prisma.FacultySelect;

export const toAttribution = (
  u: AttributionUser | null | undefined,
): AttributionDto | null =>
  u
    ? {
        id: u.id,
        name: u.name,
        credentials: u.credentials,
        designation: u.designation,
        founding: Boolean(u.designation) && u.founding,
      }
    : null;

/** Student-safe case: hidden fields are dropped here, in one place. */
export function caseToStudent(
  c: Case & {
    contributor?: AttributionUser | null;
    reviewer?: AttributionUser | null;
  },
  opts: { locked: boolean },
): StudentCaseDto {
  const full = caseToAdmin(c);
  return {
    id: full.id,
    code: full.code,
    title: full.title,
    subtitle: full.subtitle,
    region: full.region,
    modality: full.modality,
    examination: full.examination,
    difficulty: full.difficulty,
    caseType: full.caseType,
    views: full.views,
    access: full.access,
    modes: full.modes,
    examMinutes: full.examMinutes,
    averageCompletionMinutes: full.averageCompletionMinutes,
    targetProfessions: full.targetProfessions,
    presentingQuestion: full.presentingQuestion,
    reportingTask: full.reportingTask,
    learningObjectives: full.learningObjectives,
    patient: full.patient,
    relatedArticles: full.relatedArticles,
    reportSections: reportSectionViews(full.region),
    ...(opts.locked ? {} : { coachHints: full.coachHints }),
    featured: full.featured,
    contributorId: full.contributorId ?? null,
    reviewerId: full.reviewerId ?? null,
    contributor: toAttribution(c.contributor),
    reviewer: toAttribution(c.reviewer),
    locked: opts.locked,
  };
}

// ───────────────────────── Knowledge Base ─────────────────────────

const KB_DETAIL_KEYS = [
  'definition',
  'causes',
  'normalAppearance',
  'regionInfo',
  'comparison',
  'assessment',
  'reportingExamples',
  'commonErrors',
  'pearl',
  'practice',
  'keyPoints',
  'sections',
] as const;

export function articleInputToData(dto: KbArticleInputDto) {
  const details: Record<string, unknown> = {};
  for (const key of KB_DETAIL_KEYS)
    if (dto[key] !== undefined) details[key] = dto[key];
  return {
    kbId: dto.kbId,
    title: dto.title,
    cardTitle: dto.cardTitle,
    category: dto.category,
    subcategory: dto.subcategory ?? '',
    region: dto.region,
    knowledgeType: dto.knowledgeType,
    examRelevance: dto.examRelevance,
    summary: dto.summary,
    description: dto.description,
    readTime: dto.readTime ?? '',
    image: dto.image ?? '',
    imageAlt: dto.imageAlt ?? '',
    keywords: dto.keywords ?? [],
    keyTerms: dto.keyTerms ?? [],
    learningObjective: dto.learningObjective,
    coreConcept: dto.coreConcept,
    details: json(details),
    relatedCases: dto.relatedCases ?? [],
    relatedArticles: dto.relatedArticles ?? [],
    relatedGlossary: dto.relatedGlossary ?? [],
    references: json(dto.references ?? []),
    ai: dto.ai ? json(dto.ai) : undefined,
    demo: dto.demo ?? false,
  } satisfies Omit<Prisma.KbArticleUncheckedCreateInput, 'slug'>;
}

export function articleToAdmin(a: KbArticle): AdminKbArticleDto {
  return {
    kbId: a.kbId,
    slug: a.slug,
    title: a.title,
    cardTitle: a.cardTitle,
    category: a.category,
    subcategory: a.subcategory,
    region: a.region,
    knowledgeType: a.knowledgeType,
    examRelevance: a.examRelevance,
    summary: a.summary,
    description: a.description,
    readTime: a.readTime,
    image: a.image,
    imageAlt: a.imageAlt,
    keywords: a.keywords,
    keyTerms: a.keyTerms,
    learningObjective: a.learningObjective,
    coreConcept: a.coreConcept,
    ...(a.details as object),
    relatedCases: a.relatedCases,
    relatedArticles: a.relatedArticles,
    relatedGlossary: a.relatedGlossary,
    references: a.references as unknown as AdminKbArticleDto['references'],
    ai: (a.ai ?? {
      teachingFocus: '',
      feedbackTemplate: '',
      reviewNotes: '',
    }) as unknown as AdminKbArticleDto['ai'],
    demo: a.demo,
    status: a.status,
    updatedAt: a.updatedAt,
  };
}

export function articleToPublic(a: KbArticle): KbArticleDto {
  const {
    ai: _ai,
    status: _status,
    updatedAt: _u,
    ...rest
  } = articleToAdmin(a);
  void _ai;
  void _status;
  void _u;
  return rest;
}

// ───────────────────────── Glossary / toolkit / testimonials ─────────────────────────

export const glossaryInputToData = (dto: GlossaryTermInputDto) => ({
  term: dto.term,
  termKey: dto.term.toLowerCase(),
  category: dto.category,
  bodyRegion: dto.bodyRegion,
  definition: dto.definition,
  reportingExample: dto.reportingExample ?? '',
  preferredAlternatives: dto.preferredAlternatives ?? [],
  avoidUsing: dto.avoidUsing ?? [],
  relatedTerms: dto.relatedTerms ?? [],
  clinicalPearl: dto.clinicalPearl ?? '',
  searchSynonyms: dto.searchSynonyms ?? [],
});

export const glossaryToAdmin = (g: GlossaryTerm): AdminGlossaryTermDto => ({
  slug: g.slug,
  term: g.term,
  category: g.category,
  bodyRegion: g.bodyRegion,
  definition: g.definition,
  reportingExample: g.reportingExample,
  preferredAlternatives: g.preferredAlternatives,
  avoidUsing: g.avoidUsing,
  relatedTerms: g.relatedTerms,
  clinicalPearl: g.clinicalPearl,
  searchSynonyms: g.searchSynonyms,
  status: g.status,
  updatedAt: g.updatedAt,
});

export const toolkitInputToData = (dto: ToolkitResourceInputDto) => ({
  title: dto.title,
  titleKey: dto.title.toLowerCase(),
  category: dto.category,
  pdf: dto.pdf,
  pdfStatus: dto.pdfStatus,
  thumbnail: dto.thumbnail ?? '',
});

export const toolkitToAdmin = (
  t: ToolkitResource,
): AdminToolkitResourceDto => ({
  id: t.id,
  title: t.title,
  category: t.category,
  pdf: t.pdf,
  pdfStatus: t.pdfStatus,
  thumbnail: t.thumbnail,
  status: t.status,
  updatedAt: t.updatedAt,
});

export const testimonialInputToData = (dto: TestimonialInputDto) => ({
  quote: dto.quote,
  name: dto.name,
  course: dto.course ?? '',
  rating: dto.rating ?? 5,
});

export const testimonialToAdmin = (t: Testimonial): AdminTestimonialDto => ({
  id: t.id,
  quote: t.quote,
  name: t.name,
  course: t.course,
  rating: t.rating,
  status: t.status,
  updatedAt: t.updatedAt,
});

/** Drops admin-only keys from any admin DTO. */
export function withoutAdminFields<
  T extends { status?: unknown; updatedAt?: unknown },
>(item: T) {
  const { status: _s, updatedAt: _u, ...rest } = item;
  void _s;
  void _u;
  return rest;
}
