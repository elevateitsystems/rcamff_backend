import { readFileSync } from 'fs';
import { join } from 'path';
import {
  coachAnswer,
  coachAssist,
  coachRefusal,
  coachTerminology,
} from '../coach/coach.guide';
import { CASE_REGIONS, REPORT_DOMAINS } from './content.constants';
import { checklistOf, REGION_CHECKLISTS } from './region-checklists';
import { checklistFor, reportSections, sectionInfo } from './region-sections';

const seed = <T>(name: string) =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'prisma/seed-data', `${name}.json`),
      'utf8',
    ),
  ) as T[];

describe('regional checklists', () => {
  it('cover every region checklist in the toolkit, in the same category', () => {
    const toolkit = seed<{ id: string; category: string }>('toolkit').filter(
      (t) => t.category !== 'Fracture',
    );
    expect(
      Object.values(REGION_CHECKLISTS)
        .map((c) => `${c.toolkitId} ${c.category}`)
        .sort(),
    ).toEqual(toolkit.map((t) => `${t.id} ${t.category}`).sort());
  });

  it.each(CASE_REGIONS)('%s is complete', (region) => {
    const c = checklistOf(region)!;
    expect(region.length).toBeLessThanOrEqual(40); // database column
    expect(c.dontForget.length).toBeGreaterThan(3);
    expect(c.wording.length).toBeGreaterThan(2);
    const sections = reportSections(region);
    expect(sections.map((s) => s.key)).toEqual([...REPORT_DOMAINS]);
    for (const s of sections) {
      const items = checklistFor(region, s.key);
      expect(items.length).toBeGreaterThanOrEqual(3);
      expect(new Set(items).size).toBe(items.length);
      for (const text of [
        s.title,
        s.prompt,
        s.placeholder,
        s.tip,
        s.question,
        s.explanation,
      ])
        expect(text).toBeTruthy();
      expect(s.terms.length).toBeGreaterThan(3);
    }
  });

  it('uses the headings of the client’s sheets', () => {
    const titles = (region: string) =>
      reportSections(region).map((s) => s.title);
    expect(titles('Knee')).toEqual([
      'Adequacy',
      'Alignment',
      'Bones',
      'Cartilage / Joint Spaces',
      'Soft Tissues',
      'Clinical Impression',
    ]);
    expect(titles('Chest')[1]).toBe('Airways / Apices');
    expect(titles('Chest')[3]).toBe('Cardiomediastinum');
    expect(titles('Cervical Spine')[3]).toBe('Canal / Disc Spaces');
    expect(titles('Lumbar Spine')[3]).toBe('Cartilage / Disc Spaces');
  });

  it('never talks about joints or fat pads on a chest film', () => {
    for (const key of ['alignment', 'cartilage', 'softTissues'] as const) {
      const s = sectionInfo('Chest', key);
      expect(
        [s.prompt, s.placeholder, s.tip, s.question, s.explanation].join(' '),
      ).not.toMatch(/joint|fat pad|bones/i);
    }
  });

  it('falls back to standard sections for an unknown region', () => {
    expect(reportSections('Skull')).toHaveLength(6);
    expect(reportSections('constructor')[1].title).toBe('Alignment');
    expect(checklistFor('Skull', 'bones')).toEqual([]);
  });

  it('only seed regions that exist, with rubrics totalling 100', () => {
    for (const c of seed<{
      region: string;
      rubric: Record<string, { maxPoints: number }>;
    }>('cases')) {
      expect(CASE_REGIONS).toContain(c.region);
      expect(Object.values(c.rubric).reduce((s, r) => s + r.maxPoints, 0)).toBe(
        100,
      );
    }
  });
});

describe('coach guide with regional checklists', () => {
  const c = { region: 'Hip', coachHints: {}, relatedArticles: [] };
  const ask = (q: string, region = 'Hip') =>
    coachAnswer({ ...c, region }, 'bones', q, () => undefined);

  it('uses the region for every step', () => {
    expect(coachAssist(c, 'bones', 2, () => undefined).bullets).toContain(
      `Check: ${checklistFor('Hip', 'bones')[0]}`,
    );
    expect(coachRefusal(c, 'bones').bullets!.length).toBeGreaterThan(5);
    expect(coachTerminology('Chest', 'cartilage').title).toBe(
      'Terminology · Cardiomediastinum',
    );
  });

  it('answers measurement, fracture and review-area questions', () => {
    expect(ask('Which lines should I check?').bullets).toContain(
      'Femoral neck–shaft angle: 120–135°',
    );
    expect(ask('How do I describe a fracture?').title).toBe(
      'How to describe a fracture',
    );
    expect(ask('What do people miss here?').title).toBe('Don’t forget · Hip');
    // No measurements on this sheet: the general checklist answers instead of an empty list.
    expect(ask('Which lines should I check?', 'Trauma Series').bullets).toEqual(
      checklistFor('Trauma Series', 'bones'),
    );
  });

  it('recommend chest articles only on a chest, and only articles that exist', () => {
    const regions = new Map(
      seed<{ slug: string; region: string }>('kb-articles').map((a) => [
        a.slug,
        a.region,
      ]),
    );
    for (const region of CASE_REGIONS)
      for (const { article } of reportSections(region)) {
        expect(regions.has(article)).toBe(true);
        if (region !== 'Chest') expect(regions.get(article)).not.toBe('Chest');
      }
    expect(sectionInfo('Chest', 'softTissues').article).toBe(
      'airspace-opacity',
    );
    expect(sectionInfo('Lumbar Spine', 'alignment').article).toBe(
      'normal-spinal-alignment',
    );
  });
});
