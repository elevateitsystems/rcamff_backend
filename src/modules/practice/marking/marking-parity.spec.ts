import { readFileSync } from 'fs';
import { join } from 'path';
import { assessReport, type MarkingCase, type ReportContent } from './engine';

/**
 * The server must mark exactly like the frontend did. The fixture was produced by running the
 * frontend's own `assessReport` over 5 report styles × 8 cases; the server copy must agree.
 * The cases are a frozen copy from that moment, because the seed cases may be edited later.
 */
describe('marking engine parity with the frontend', () => {
  const cases = JSON.parse(
    readFileSync(join(__dirname, '__fixtures__/frontend-cases.json'), 'utf8'),
  ) as Array<MarkingCase & { id: string }>;
  const fixtures = JSON.parse(
    readFileSync(join(__dirname, '__fixtures__/frontend-parity.json'), 'utf8'),
  ) as Array<{ caseId: string; content: ReportContent; expected: unknown }>;

  it('has fixtures for every seed case', () => {
    expect(new Set(fixtures.map((f) => f.caseId)).size).toBe(cases.length);
  });

  it.each(fixtures.map((f, i) => [i, f.caseId, f.content.mode, f] as const))(
    '#%i %s (%s) matches',
    (_i, caseId, _mode, f) => {
      const c = cases.find((x) => x.id === caseId)!;
      expect(assessReport(c, f.content)).toEqual(f.expected);
    },
  );

  it('scores a Gold-Standard-like coach report highly and an empty one at zero', () => {
    const c = cases[0];
    const gs = (
      c as unknown as { goldStandard: { sections: Record<string, string> } }
    ).goldStandard.sections;
    expect(
      assessReport(c, { mode: 'coach', sections: gs }).score,
    ).toBeGreaterThanOrEqual(85);
    expect(assessReport(c, { mode: 'coach', sections: {} })).toMatchObject({
      score: 0,
      grade: 'N',
    });
  });
});
