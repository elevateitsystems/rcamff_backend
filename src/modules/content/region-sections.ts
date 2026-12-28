/**
 * The six report sections as shown for each body region. The keys (`adequacy` … `impression`) and
 * limits never change; only headings and texts do. On a chest film, for example, the client's sheet
 * calls the `cartilage` section "Cardiomediastinum", and on a spine it covers the disc spaces.
 */
import {
  domainArticles,
  domainTips,
  reportDomains,
} from '../practice/marking/engine';
import type { ReportDomain } from './content.constants';
import {
  checklistOf,
  FRACTURE_CHECKLIST,
  type RegionChecklist,
} from './region-checklists';

export interface SectionText {
  title: string;
  prompt: string;
  placeholder: string;
  /** One-line advice, used in feedback. */
  tip: string;
  /** Coach: first step of the help ladder. */
  question: string;
  /** Coach: how to assess this section. */
  explanation: string;
  /** Coach: useful terms, linked to the glossary. */
  terms: string[];
  /** Knowledge Base slug. */
  article: string;
}

export interface ReportSectionInfo extends SectionText {
  key: ReportDomain;
  letter: string;
  limit: number;
}

type Texts = Omit<SectionText, 'prompt' | 'placeholder' | 'tip' | 'article'> &
  Partial<Pick<SectionText, 'prompt' | 'placeholder' | 'tip' | 'article'>>;

const standard: Record<ReportDomain, Texts> = {
  adequacy: {
    title: 'Adequacy',
    question:
      'Before you describe any finding: what projections do you have, and is each one good enough to answer the clinical question?',
    explanation:
      'Adequacy tells the reader how much confidence to place in your report. Name the projections, then comment on positioning (including rotation), exposure and any limitation. A limited study should be described as limited — not over-interpreted.',
    terms: [
      'Projection',
      'Rotation',
      'Exposure',
      'Collimation',
      'Inspiration',
      'Limitation',
    ],
  },
  alignment: {
    title: 'Alignment',
    question:
      'What normal relationships should exist between these bones or structures — and are they maintained on every view?',
    explanation:
      'Alignment describes the relationships between structures. Use reference lines or relationships where they exist, describe any displacement by direction and degree, and state clearly when alignment is normal.',
    terms: [
      'Displacement',
      'Angulation',
      'Subluxation',
      'Dislocation',
      'Congruent',
      'Translation',
    ],
  },
  bones: {
    title: 'Bones',
    question:
      'Have you traced every cortex from one end to the other, on every projection, in the same order each time?',
    explanation:
      'A systematic bone review prevents satisfaction of search. Trace cortices in a fixed order, then assess the trabecular pattern and density. Describe any abnormality by bone, location, pattern and extent.',
    terms: [
      'Cortex',
      'Trabecular pattern',
      'Lucency',
      'Sclerosis',
      'Periosteal reaction',
      'Comminuted',
    ],
  },
  cartilage: {
    title: 'Cartilage / Joint Spaces',
    question:
      'If you compare each joint space with its neighbour or the other side, is it uniform and are the surfaces congruent?',
    explanation:
      'On plain radiographs, cartilage is assessed indirectly through joint space width and the articular surfaces. Compare compartments, comment on congruity and look for erosions or subchondral change.',
    terms: [
      'Joint space narrowing',
      'Articular surface',
      'Congruity',
      'Erosion',
      'Subchondral',
      'Effusion',
    ],
  },
  softTissues: {
    title: 'Soft Tissues',
    tip: 'Review the soft tissues and fat planes, stating relevant negatives.',
    question:
      "Which soft-tissue structures can hint at an injury you can't see in the bone?",
    explanation:
      'Soft tissues often carry the clue to an occult injury. Look for swelling, displaced fat pads or planes, effusions, gas and calcification — and report relevant negatives.',
    terms: [
      'Soft-tissue swelling',
      'Fat pad',
      'Fat plane',
      'Effusion',
      'Calcification',
      'Opacity',
    ],
  },
  impression: {
    title: 'Clinical Impression',
    question:
      'If the referrer read only your impression, would they know the answer to their question and what to do next?',
    explanation:
      'The impression is a conclusion, not a repeat of the findings. Lead with the most clinically important finding, answer the referral question, and add a recommendation only when it changes management.',
    terms: [
      'In keeping with',
      'Consistent with',
      'Suspicious for',
      'No acute bony injury',
      'Recommend',
      'Clinical correlation',
    ],
  },
};

const disc = {
  prompt: 'Disc space heights, endplates and the small joints of the spine.',
  placeholder:
    'e.g. Disc height at each level, endplates, facet or other small joints…',
  tip: 'Compare the disc space height at each level with its neighbours, then comment on the endplates and the small joints.',
  question:
    'If you compare each disc space with the level above and below, is the height what you would expect?',
  explanation:
    'Discs are not visible on plain radiographs, so they are assessed through the height of the disc space and the endplates. Compare neighbouring levels in a fixed order, then assess the small joints.',
  terms: [
    'Intervertebral disc space',
    'Endplate',
    'Facet joint',
    'Osteophyte',
    'Sclerosis',
    'Neural foramen',
  ],
};

/** Texts for sections that mean something different in a region. Titles come from the checklist. */
const special: Record<
  string,
  Partial<Record<ReportDomain, Omit<Texts, 'title'>>>
> = {
  Chest: {
    alignment: {
      prompt: 'Trachea, carina, hila, lung apices and pleural spaces.',
      placeholder:
        'e.g. Position of the trachea and carina, the hila, both apices, the pleural spaces…',
      tip: 'Describe the trachea and carina, the hila, both apices and the pleural spaces, and say so clearly when they are normal.',
      question:
        'Is the trachea where you would expect it, and have you compared both hila, both apices and both pleural edges?',
      explanation:
        'Start with the airway: follow the trachea down to the carina and note its position. Then compare the hila, the lung apices and the pleural spaces, left with right. Describe any shift by direction, and state clearly when the appearances are normal.',
      terms: [
        'Trachea',
        'Carina',
        'Hilum',
        'Lung apex',
        'Pleural space',
        'Volume loss',
      ],
      article: 'systematic-chest-review',
    },
    cartilage: {
      prompt: 'Heart size and contour, mediastinum, aorta and hila.',
      placeholder:
        'e.g. Heart size and contour, mediastinal width, aortic contour, hilar size and symmetry…',
      tip: 'Comment on the heart size and contour, the mediastinal and aortic contours, and the hila.',
      question:
        'Can you follow every border of the heart and mediastinum, and is the projection suitable for judging heart size?',
      explanation:
        'Assess the heart size and contour, then the width and contours of the mediastinum, the aorta and the hila. Consider the projection first: an AP or supine film enlarges the heart and widens the mediastinum.',
      terms: [
        'Cardiothoracic ratio',
        'Mediastinum',
        'Aortic contour',
        'Hilum',
        'Silhouette sign',
        'Cardiac contour',
      ],
      article: 'systematic-chest-review',
    },
    softTissues: {
      prompt:
        'Lung fields, diaphragms, costophrenic angles, chest wall and any devices.',
      placeholder:
        'e.g. Lungs zone by zone, diaphragms, costophrenic angles, chest wall, lines or tubes…',
      tip: 'Review the lungs zone by zone, the diaphragms, the costophrenic angles and the chest wall, stating relevant negatives.',
      question:
        'Have you compared the lungs zone by zone, left with right, all the way out to the chest wall?',
      explanation:
        'Compare the lungs zone by zone, left with right, then check the diaphragms, the costophrenic angles, the chest wall and any lines or tubes. Finish with the hidden areas: behind the heart and below the diaphragm. Report relevant negatives.',
      terms: [
        'Airspace opacity',
        'Lung zone',
        'Costophrenic angle',
        'Hemidiaphragm',
        'Lung markings',
        'Silhouette sign',
      ],
    },
  },
  'Cervical Spine': {
    cartilage: {
      ...disc,
      prompt: 'Disc spaces, spinal canal width and neural foramina.',
      placeholder:
        'e.g. Disc height at each level, spinal canal width, neural foramina if oblique views…',
      tip: 'Compare the disc space height at each level, then comment on the spinal canal and, on oblique views, the neural foramina.',
    },
  },
  'Thoracic Spine': { cartilage: disc },
  'Lumbar Spine': { cartilage: disc },
};

const SPINE = ['Cervical Spine', 'Thoracic Spine', 'Lumbar Spine', 'Scoliosis'];

/** `domainArticles` has chest articles for two sections; other regions need their own reading. */
function articleFor(region: string, key: ReportDomain): string {
  if (region !== 'Chest') {
    if (key === 'alignment')
      return SPINE.includes(region)
        ? 'normal-spinal-alignment'
        : 'objective-description';
    if (key === 'softTissues') return 'objective-description';
  }
  return domainArticles[key];
}

/** The six sections, in report order, with the headings and texts for this region. */
export function reportSections(region: string): ReportSectionInfo[] {
  const titles: RegionChecklist['titles'] = checklistOf(region)?.titles ?? {};
  const own = Object.prototype.hasOwnProperty.call(special, region)
    ? special[region]
    : {};
  return reportDomains.map((d) => ({
    key: d.key,
    letter: d.letter,
    prompt: d.prompt,
    placeholder: d.placeholder,
    tip: domainTips[d.key],
    article: articleFor(region, d.key),
    ...standard[d.key],
    ...own[d.key],
    title:
      titles[d.key as Exclude<ReportDomain, 'impression'>] ??
      standard[d.key].title,
    limit: d.limit,
  }));
}

/** Heading used when reports from several regions are combined (Progress page). */
export const standardTitle = (key: ReportDomain) => standard[key].title;

export const sectionInfo = (region: string, key: ReportDomain) =>
  reportSections(region).find((s) => s.key === key)!;

/** What the API returns: everything the report form needs to draw the six fields. */
export const reportSectionViews = (region: string) =>
  reportSections(region).map(
    ({ key, letter, title, prompt, placeholder, limit }) => ({
      key,
      letter,
      title,
      prompt,
      placeholder,
      limit,
    }),
  );

export const checklistFor = (region: string, key: ReportDomain): string[] =>
  checklistOf(region)?.sections[key] ?? [];

export { FRACTURE_CHECKLIST };
