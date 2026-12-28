/** Checks around the AI coach. Pure functions, so they can be tested on their own. */

/** "Write this for me" requests are refused without asking the AI (see also `diagnosisPattern`). */
export const writeForMePattern =
  /\b(write|draft|complete|finish|fill (in|out)|do)\b.{0,60}\b(section|report|impression|findings?|sentences?|it|this)\b.{0,20}\bfor me\b/i;

/** "Am I right?" asks the coach to confirm a finding, so it is refused the same way. */
export const confirmPattern =
  /\b(am i (right|correct|wrong)|(is|was) (this|that|it|my (answer|finding|diagnosis|impression)) (right|correct|wrong)|did i get (it|this|that) right|can you confirm)\b/i;

/** Words that describe a finding but do not identify it. */
const MODIFIERS = new Set(
  'a an the of in on at to with and or left right bilateral subtle mild moderate severe small large minimal minimally marked acute chronic likely possible probable suspected type displaced nondisplaced undisplaced non associated lesion'.split(
    ' ',
  ),
);
/** Everyday teaching words: naming one of these alone gives nothing away. */
const GENERIC = new Set(
  'fracture dislocation effusion avulsion swelling opacity injury joint'.split(
    ' ',
  ),
);
const ASSERTS =
  /\b(this|it|these|there|image|images|radiographs?|case|patient|findings?|you)\b.{0,50}\b(is|are|has|have|looks?|shows?|suggests?|represents?|indicates?|likely|probably|consistent with|in keeping with)\b/;

const simplify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’‘']s?\b/g, '')
    .replace(/[-\u2010-\u2015]/g, ' ')
    .replace(/ae/g, 'e')
    .replace(/oe/g, 'e');
const words = (s: string) => simplify(s).match(/[a-z]+/g) ?? [];
/** fibula/fibular, fracture/fractures/fractured, dislocation/dislocated */
const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w);

/** "Radial head fracture with joint effusion" → ["Radial head fracture", "joint effusion"] */
export const splitFindings = (pathology: string): string[] =>
  pathology
    .split(/\b(?:with|and|plus|due to|secondary to|associated)\b|[,;/+()]/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

/**
 * True when a reply names one of the case's findings. The model is never given the diagnosis, but it
 * could guess it from the history. It errs on the safe side: a blocked reply becomes guide text.
 */
export function leaksDiagnosis(parts: string[], pathology: string): boolean {
  const findings = splitFindings(pathology).map((f) => {
    const core = words(f)
      .filter((w) => !MODIFIERS.has(w) && w.length > 1)
      .map((w) => ({ word: w, stem: stem(w) }));
    return { phrase: words(f).join(' '), core };
  });
  // Clauses, so that words from separate sentences are never combined.
  const clauses = parts.flatMap((p) => p.split(/[.!?;:\n]+/));
  return clauses.some((clause) => {
    const tokens = words(clause);
    const text = tokens.join(' ');
    const stems = tokens.map(stem);
    return findings.some(({ phrase, core }) => {
      if (!phrase) return false;
      if (` ${text} `.includes(` ${phrase} `)) return true;
      const head = core.at(-1);
      if (!head) return false;
      const at = stems.flatMap((s, i) => (s === head.stem ? [i] : []));
      if (!at.length) return false;
      // A rare word such as "pneumothorax" or "osteoarthritis", stated as a finding of this case.
      if (
        !GENERIC.has(head.word) &&
        (core.length === 1 || ASSERTS.test(simplify(clause)))
      )
        return true;
      // Otherwise the identifying words must stand close to the head word, in any order.
      const need = core.length >= 4 ? core.length - 2 : core.length;
      if (need < 2) return false;
      const span = core.length + 2;
      return at.some((i) => {
        for (let from = Math.max(0, i - span + 1); from <= i; from++) {
          const window = new Set(stems.slice(from, from + span));
          if (core.filter((c) => window.has(c.stem)).length >= need)
            return true;
        }
        return false;
      });
    });
  });
}
