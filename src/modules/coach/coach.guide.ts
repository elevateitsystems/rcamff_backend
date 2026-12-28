// Built-in coach guidance (first ported from the frontend's `lib/coach.ts`). Checklists, measurements
// and wording come from the client's regional checklists; section texts from `region-sections.ts`.
// Used for the assistance ladder and terminology, and as the fallback when the AI is unavailable.
// It teaches a method and directs attention; it never writes the report or states the diagnosis.
import { randomBytes } from 'crypto';
import { checklistOf } from '../content/region-checklists';
import {
  checklistFor,
  FRACTURE_CHECKLIST,
  sectionInfo,
} from '../content/region-sections';
import {
  coachHint,
  domainTips,
  type ReportDomain,
} from '../practice/marking/engine';

export type CoachKind =
  | 'question'
  | 'hint'
  | 'explain'
  | 'resource'
  | 'terminology'
  | 'check'
  | 'refusal'
  | 'answer'
  | 'done';

export interface CoachLink {
  label: string;
  href: string;
}

export interface CoachMessage {
  id: string;
  role: 'coach';
  domain: ReportDomain;
  kind: CoachKind;
  title?: string;
  text: string;
  bullets?: string[];
  links?: CoachLink[];
}

/** What the guide needs to know about a case (never the diagnosis or Gold Standard). */
export interface CoachCase {
  region: string;
  coachHints: Partial<Record<ReportDomain, string[]>>;
  relatedArticles: string[];
}

export type TitleFor = (slug: string) => string | undefined;

/** The progressive assistance ladder for each section. */
export const coachStages = [
  'Question',
  'Hint',
  'Explanation',
  'Knowledge Base',
] as const;

export const nextId = () =>
  `coach-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

export function articleSlugs(c: CoachCase, domain: ReportDomain): string[] {
  return [
    ...new Set([sectionInfo(c.region, domain).article, ...c.relatedArticles]),
  ].slice(0, 3);
}

export function articleLinks(
  c: CoachCase,
  domain: ReportDomain,
  titleFor: TitleFor,
): CoachLink[] {
  return articleSlugs(c, domain)
    .map((slug) => ({
      label: titleFor(slug) ?? '',
      href: `/knowledge-base/${slug}`,
    }))
    .filter((link) => link.label);
}

const terminologyLinks = (region: string, domain: ReportDomain): CoachLink[] =>
  sectionInfo(region, domain).terms.map((term) => ({
    label: term,
    href: `/glossary?q=${encodeURIComponent(term)}`,
  }));

/** The next step on the progressive assistance ladder (stage = how many steps already shown). */
export function coachAssist(
  c: CoachCase,
  domain: ReportDomain,
  stage: number,
  titleFor: TitleFor,
): CoachMessage {
  const hints = c.coachHints[domain] ?? [];
  const section = sectionInfo(c.region, domain);
  const { title } = section;
  if (stage <= 0)
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'question',
      title: `${coachStages[0]} · ${title}`,
      text: section.question,
    };
  if (stage === 1)
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'hint',
      title: `${coachStages[1]} · ${title}`,
      text: hints[0] ?? section.tip,
    };
  if (stage === 2)
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'explain',
      title: `${coachStages[2]} · ${title}`,
      text: section.explanation,
      bullets: [
        ...(hints[1] ? [`Look again: ${hints[1]}`] : []),
        ...checklistFor(c.region, domain).map((item) => `Check: ${item}`),
      ],
    };
  if (stage === 3)
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'resource',
      title: `${coachStages[3]} · ${title}`,
      text: 'These resources explain the method in more depth. Read one, then return to the images and write this section in your own words.',
      links: articleLinks(c, domain, titleFor),
    };
  return {
    id: nextId(),
    role: 'coach',
    domain,
    kind: 'done',
    text: 'You’ve worked through every level of help for this section. Write it in your own words, then use “Check my section” — your full feedback arrives after you submit.',
  };
}

/** "Instead of X, write Y" pairs from the region's checklist. */
export const wordingFor = (region: string): string[] =>
  (checklistOf(region)?.wording ?? []).map(
    ([avoid, prefer]) => `Instead of “${avoid}”, write “${prefer}”`,
  );

export function coachTerminology(
  region: string,
  domain: ReportDomain,
): CoachMessage {
  const bullets = wordingFor(region);
  return {
    id: nextId(),
    role: 'coach',
    domain,
    kind: 'terminology',
    title: `Terminology · ${sectionInfo(region, domain).title}`,
    text: 'Precise, accepted terms make a report clear and unambiguous. Open any term for its definition and a reporting example.',
    ...(bullets.length ? { bullets } : {}),
    links: terminologyLinks(region, domain),
  };
}

export function coachCheck(
  region: string,
  domain: ReportDomain,
  text: string,
): CoachMessage {
  const { title, tip } = sectionInfo(region, domain);
  const result = coachHint(domain, text);
  return {
    id: nextId(),
    role: 'coach',
    domain,
    kind: 'check',
    title: `Section check · ${title}`,
    text: result
      ? // The engine's advice is generic; use this region's.
        result.message.replace(domainTips[domain], tip)
      : 'This section is empty. Start with what you can see, using the checklist approach — the coach can give you a guiding question first.',
  };
}

export const diagnosisPattern =
  /\b(diagnos\w*|answer|what('?s| is) (it|wrong|the (finding|abnormality|pathology|problem|injury))|tell me|is (there|it) (a|an|any)\b|is this (a|an|normal)|what does (it|this) show|give me)\b/i;

export function coachRefusal(c: CoachCase, domain: ReportDomain): CoachMessage {
  return {
    id: nextId(),
    role: 'coach',
    domain,
    kind: 'refusal',
    title: 'I can’t give you the answer',
    text: 'Deciding what the images show is the skill you’re practising, so I won’t confirm findings or the diagnosis. Here is how to check for yourself:',
    bullets: [
      sectionInfo(c.region, domain).question,
      ...checklistFor(c.region, domain).map((item) => `Check: ${item}`),
    ],
  };
}

/** Rule-based reply to a free-text question (frontend `coachAnswer`). */
export function coachAnswer(
  c: CoachCase,
  domain: ReportDomain,
  question: string,
  titleFor: TitleFor,
): CoachMessage {
  const lower = question.toLowerCase();
  const region = c.region;
  const section = sectionInfo(region, domain);
  if (diagnosisPattern.test(lower)) return coachRefusal(c, domain);
  if (
    /\b(term|terms|word|words|phrase|wording|vocab\w*|call it|language)\b/.test(
      lower,
    )
  )
    return coachTerminology(region, domain);
  const measurements = checklistOf(region)?.measurements ?? [];
  if (
    measurements.length &&
    /\b(line|lines|angle|measur\w*|ratio|interval|space|clear space)\b/.test(
      lower,
    )
  )
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'answer',
      title: `Lines and measurements · ${region}`,
      text: 'These reference lines and measurements are commonly used for this region. Apply each one to the images and describe what you find:',
      bullets: measurements,
    };
  if (/\bfractur\w*/.test(lower))
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'answer',
      title: 'How to describe a fracture',
      text: 'This works for any fracture. If you find one, cover each point; if you do not, say which bones you checked.',
      bullets: FRACTURE_CHECKLIST,
    };
  if (/\b(forget|miss|missed|overlook\w*|hidden|review areas?)\b/.test(lower))
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'answer',
      title: `Don’t forget · ${region}`,
      text: 'These areas are often missed on this examination. Check each one before you finish:',
      bullets: checklistOf(region)?.dontForget ?? [],
    };
  if (/\b(normal|negative|nothing|unremarkable)\b/.test(lower))
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'answer',
      title: 'Reporting normal findings',
      text: 'Normal findings still belong in a systematic report. State them briefly and specifically — e.g. “Joint spaces are preserved” rather than “looks fine”. Relevant negatives show the reader you checked.',
      links: [
        {
          label: titleFor('precise-language') ?? 'Using precise language',
          href: '/knowledge-base/precise-language',
        },
      ],
    };
  if (
    domain === 'impression' ||
    /\b(impression|conclu\w*|summar\w*|recommend\w*)\b/.test(lower)
  )
    return {
      id: nextId(),
      role: 'coach',
      domain,
      kind: 'answer',
      title: 'Writing the impression',
      text: sectionInfo(region, 'impression').explanation,
      bullets: checklistFor(region, 'impression'),
      links: [
        {
          label: titleFor('clear-impression') ?? 'Writing a clear impression',
          href: '/knowledge-base/clear-impression',
        },
      ],
    };
  return {
    id: nextId(),
    role: 'coach',
    domain,
    kind: 'answer',
    title: `${section.title} · ${region} checklist`,
    text: `${section.tip} For this examination, work through:`,
    bullets: checklistFor(region, domain),
  };
}

export const coachSuggestedQuestions: Record<ReportDomain, string[]> = {
  adequacy: [
    'What should I include in adequacy?',
    'Which terms describe image quality?',
  ],
  alignment: [
    'Which lines should I check?',
    'How do I describe normal alignment?',
  ],
  bones: ['How should I search the bones?', 'What words describe a fracture?'],
  cartilage: [
    'How do I assess the joint spaces?',
    'How do I report a normal joint?',
  ],
  softTissues: [
    'Which soft tissues matter here?',
    'What terms describe soft-tissue signs?',
  ],
  impression: [
    'How do I write a good impression?',
    'Should I add a recommendation?',
  ],
};
