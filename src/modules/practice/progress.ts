import { standardTitle } from '../content/region-sections';
import { reportDomains } from './marking/engine';
import type { ProgressResponse } from './dto/practice.dto';

/** Port of the frontend `lib/progress.ts` (summariseProgress + recommendNextCase). */

export interface ProgressReport {
  caseId: string;
  region: string;
  mode: 'coach' | 'exam';
  submittedAt: string;
  score: number;
  domains: Array<{ key: string; percent: number }>;
}

const dayKey = (iso: string) => iso.slice(0, 10);
const average = (v: number[]) =>
  v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;

function streak(reports: ProgressReport[], now = new Date()) {
  const days = new Set(reports.map((r) => dayKey(r.submittedAt)));
  const cursor = new Date(now);
  if (!days.has(dayKey(cursor.toISOString())))
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  let count = 0;
  while (days.has(dayKey(cursor.toISOString()))) {
    count += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return count;
}

export function summariseProgress(
  reports: ProgressReport[],
): Omit<ProgressResponse, 'recommendedCaseId'> {
  const ordered = [...reports].sort((a, b) =>
    a.submittedAt.localeCompare(b.submittedAt),
  );
  const scores = ordered.map((r) => r.score);
  const recent = average(scores.slice(-3));
  const previous = average(scores.slice(-6, -3));
  const domains = reportDomains.map((d) => ({
    key: d.key,
    title: standardTitle(d.key),
    average:
      average(
        ordered.map(
          (r) => r.domains.find((x) => x.key === d.key)?.percent ?? 0,
        ),
      ) ?? 0,
  }));
  const ranked = [...domains].sort((a, b) => b.average - a.average);
  const byRegion = new Map<string, number[]>();
  ordered.forEach((r) =>
    byRegion.set(r.region, [...(byRegion.get(r.region) ?? []), r.score]),
  );
  const exam = ordered.filter((r) => r.mode === 'exam');

  return {
    totalReports: ordered.length,
    averageScore: average(scores),
    bestScore: scores.length ? Math.max(...scores) : null,
    latestScore: scores.length ? scores[scores.length - 1] : null,
    trend: recent !== null && previous !== null ? recent - previous : null,
    streakDays: streak(ordered),
    casesCompleted: new Set(ordered.map((r) => r.caseId)).size,
    coachReports: ordered.length - exam.length,
    examReports: exam.length,
    examAverage: average(exam.map((r) => r.score)),
    timeline: ordered.map((r) => ({
      date: r.submittedAt,
      score: r.score,
      mode: r.mode,
    })),
    domains,
    strengths: ordered.length
      ? ranked.filter((d) => d.average >= 70).slice(0, 3)
      : [],
    weaknesses: ordered.length
      ? [...ranked]
          .reverse()
          .filter((d) => d.average < 75)
          .slice(0, 3)
      : [],
    regions: [...byRegion.entries()]
      .map(([region, values]) => ({
        region,
        average: average(values) ?? 0,
        count: values.length,
      }))
      .sort((a, b) => a.average - b.average),
    hasSample: false,
  };
}

/** Unattempted case in the weakest region → any unattempted → lowest best score. Openable cases preferred. */
export function recommendNextCase<C extends { id: string; region: string }>(
  cases: C[],
  reports: ProgressReport[],
  canOpen: (c: C) => boolean,
  weakestRegion: string | undefined,
): C | undefined {
  const openable = cases.filter(canOpen);
  const pool = openable.length ? openable : cases;
  if (!pool.length) return undefined;
  const attempted = new Set(reports.map((r) => r.caseId));
  const best = (id: string) => {
    const s = reports.filter((r) => r.caseId === id).map((r) => r.score);
    return s.length ? Math.max(...s) : -1;
  };
  return (
    pool.find((c) => !attempted.has(c.id) && c.region === weakestRegion) ??
    pool.find((c) => !attempted.has(c.id)) ??
    [...pool].sort((a, b) => best(a.id) - best(b.id))[0]
  );
}
