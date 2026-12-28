import { z } from 'zod';
import type { ReportDomain } from '../modules/practice/marking/engine';

export const DOMAINS: ReportDomain[] = [
  'adequacy',
  'alignment',
  'bones',
  'cartilage',
  'softTissues',
  'impression',
];
export type Rubric = Record<
  ReportDomain,
  { maxPoints: number; keyPoints: string[] }
>;

const STATUSES = ['covered', 'partial', 'missing', 'contradicted'] as const;
const QUALITIES = ['0', '1', '2', '3', '4'] as const;

/** What the AI returns. It never returns a score. */
export const MarkingSchema = z.object({
  keyPoints: z.array(
    z.object({
      id: z.string(), // "bones.0" = rubric.bones.keyPoints[0]
      status: z.enum(STATUSES),
      evidence: z.string(), // exact quote from the student's report, "" when missing
      note: z.string(), // one sentence to the student
    }),
  ),
  sections: z.array(
    z.object({
      key: z.enum([
        'adequacy',
        'alignment',
        'bones',
        'cartilage',
        'softTissues',
        'impression',
      ]),
      addressed: z.boolean(),
      quality: z.enum(QUALITIES),
      comment: z.string(),
    }),
  ),
  incorrectStatements: z.array(
    z.object({ quote: z.string(), why: z.string() }),
  ),
  termsUsed: z.array(z.string()),
  summary: z.string(),
});
export type Marking = z.infer<typeof MarkingSchema>;
export type KeyPointStatus = (typeof STATUSES)[number];

export const keyPointIds = (rubric: Rubric): string[] =>
  DOMAINS.flatMap((d) => rubric[d].keyPoints.map((_, i) => `${d}.${i}`));

const object = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const list = (items: object) => ({ type: 'array', items });
const string = { type: 'string' };

/** The same shape as MarkingSchema in the provider's strict JSON Schema subset. */
export function markingJsonSchema(rubric: Rubric, terms: string[]): object {
  return object({
    keyPoints: list(
      object({
        id: { type: 'string', enum: keyPointIds(rubric) },
        status: { type: 'string', enum: [...STATUSES] },
        evidence: string,
        note: string,
      }),
    ),
    sections: list(
      object({
        key: { type: 'string', enum: DOMAINS },
        addressed: { type: 'boolean' },
        quality: { type: 'string', enum: [...QUALITIES] },
        comment: string,
      }),
    ),
    incorrectStatements: list(object({ quote: string, why: string })),
    termsUsed: list(
      terms.length
        ? { type: 'string', enum: [...new Set(terms)] }
        : { type: 'string' },
    ),
    summary: string,
  });
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”‘’"']/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** True when the quote (or every part of a "first … second" quote) is in the student's text. */
export function isQuoted(quote: string, source: string): boolean {
  const text = norm(source);
  const q = norm(quote);
  if (!q) return false;
  if (text.includes(q)) return true;
  const parts = q
    .split(/\.{3}|…/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 1 && parts.every((p) => text.includes(p));
}

export interface StudentText {
  all: string;
  impression: string;
}

/** With no impression text, impression points can only be missing, whatever the AI says. */
export function normaliseMarking(m: Marking, text: StudentText): Marking {
  const noImpression = !text.impression.trim();
  return {
    ...m,
    keyPoints: m.keyPoints.map((k) =>
      k.status === 'missing' || (noImpression && k.id.startsWith('impression.'))
        ? { ...k, status: 'missing' as const, evidence: '' }
        : k,
    ),
    // An unsupported "you wrote this" claim is dropped rather than shown to the student.
    incorrectStatements: m.incorrectStatements.filter((s) =>
      isQuoted(s.quote, text.all),
    ),
  };
}

/** Problems that make a response unusable. Empty array = accept. */
export function validateMarking(
  m: Marking,
  rubric: Rubric,
  text: StudentText,
): string[] {
  const problems: string[] = [];
  const expected = keyPointIds(rubric);
  const got = m.keyPoints.map((k) => k.id);
  for (const id of expected)
    if (got.filter((g) => g === id).length !== 1)
      problems.push(`key point ${id} must appear exactly once`);
  for (const id of got)
    if (!expected.includes(id)) problems.push(`unknown key point ${id}`);
  for (const d of DOMAINS)
    if (m.sections.filter((s) => s.key === d).length !== 1)
      problems.push(`section ${d} must appear exactly once`);
  for (const k of m.keyPoints) {
    if (k.status === 'missing') continue;
    const source = k.id.startsWith('impression.') ? text.impression : text.all;
    if (!isQuoted(k.evidence, source))
      problems.push(`evidence for ${k.id} is not in the student's text`);
  }
  return problems;
}

const CREDIT: Record<KeyPointStatus, number> = {
  covered: 1,
  partial: 0.5,
  missing: 0,
  contradicted: 0,
};

/** All arithmetic happens here, on the server. */
export function scoreMarking(
  m: Marking,
  rubric: Rubric,
  written: Partial<Record<ReportDomain, boolean>>,
  mainFindingCap = 100,
) {
  const domains = DOMAINS.map((key) => {
    const { maxPoints: max, keyPoints } = rubric[key];
    const section = m.sections.find((s) => s.key === key)!;
    const points = keyPoints.map((label, i) => ({
      label,
      ...m.keyPoints.find((k) => k.id === `${key}.${i}`)!,
    }));
    const addressed = written[key] ?? section.addressed;
    // A section that contradicts the reference earns no writing-quality marks.
    const quality = points.some((p) => p.status === 'contradicted')
      ? 0
      : Number(section.quality) / 4;
    const coverage = points.length
      ? points.reduce((sum, p) => sum + CREDIT[p.status], 0) / points.length
      : quality;
    const score = addressed
      ? Math.round(max * (0.7 * coverage + 0.3 * quality))
      : 0;
    const percent = Math.round((score / Math.max(max, 1)) * 100);
    const rating = !addressed
      ? 'Not addressed'
      : percent >= 85
        ? 'Excellent'
        : percent >= 70
          ? 'Very good'
          : percent >= 55
            ? 'Good'
            : 'Developing';
    return { key, score, max, percent, rating, addressed, section, points };
  });
  // By convention impression.keyPoints[0] is the main diagnosis. Without it, the total cannot pass
  // the cap.
  const main = m.keyPoints.find((k) => k.id === 'impression.0')?.status;
  const missedMain =
    written.impression === false ||
    main === 'missing' ||
    main === 'contradicted';
  const score = Math.min(
    missedMain ? mainFindingCap : 100,
    domains.reduce((sum, d) => sum + d.score, 0),
  );
  const [grade, gradeLabel] =
    score >= 85
      ? ['HD', 'High Distinction']
      : score >= 75
        ? ['D', 'Distinction']
        : score >= 65
          ? ['C', 'Credit']
          : score >= 50
            ? ['P', 'Pass']
            : ['N', 'Not yet competent'];
  return { score, grade, gradeLabel, domains };
}
