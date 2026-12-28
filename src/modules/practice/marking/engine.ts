 
// Server copy of the frontend marking engine (`lib/feedback/engine.ts`, engine id `demo-rules-v2`).
// Deterministic and rule-based. Keep the logic byte-for-byte equivalent to the frontend so marks
// are identical; only the import/type header below differs. `marking-parity.spec.ts` verifies this.
// `assessReport` no longer marks student reports: it ignores negation, so a report that denies the
// diagnosis can score a High Distinction. AI marking lives in `src/ai/`; this file still provides the
// section metadata, fixed texts and word lists used there and by the coach guide.

/** The marking inputs of a case (all admin-only fields — never sent to students before submission). */
export interface MarkingCase {
  rubric: Record<ReportDomain, { maxPoints: number; keyPoints: string[] }>;
  acceptedTerminology: string[];
  relatedArticles: string[];
  whyItMatters: { missedFinding: string; clinicalImpact: string; remediationTip: string };
}
type CaseItem = MarkingCase;
// Deterministic, rule-based DEMO marking for Phase 1. No AI model is involved: the report is
// compared against the case rubric (AABCS + Clinical Impression), the accepted terminology and
// simple structure checks. It never writes the report — it only evaluates what the student wrote.
// Each domain is marked out of its rubric points and the overall score is exactly their sum.

export type ReportDomain = "adequacy" | "alignment" | "bones" | "cartilage" | "softTissues" | "impression";
export type ReportMode = "coach" | "exam";
export type LetterTone = "yellow" | "teal" | "blue" | "violet";

export const FEEDBACK_ENGINE = "demo-rules-v2";

export const reportDomains: Array<{ key: ReportDomain; letter: string; title: string; prompt: string; placeholder: string; limit: number; tone: LetterTone }> = [
  { key: "adequacy", letter: "A", title: "Adequacy", prompt: "Projections, positioning, exposure and any limitations.", placeholder: "e.g. Projections provided, whether positioning and exposure are adequate, and any limitation…", limit: 600, tone: "yellow" },
  { key: "alignment", letter: "A", title: "Alignment", prompt: "Anatomical relationships, displacement and lines.", placeholder: "e.g. Joint and bone alignment, any displacement, angulation or subluxation…", limit: 600, tone: "teal" },
  { key: "bones", letter: "B", title: "Bone", prompt: "Cortices, trabecular pattern, fractures and lesions.", placeholder: "e.g. Cortical outlines, bone density, any fracture or focal lesion…", limit: 700, tone: "blue" },
  { key: "cartilage", letter: "C", title: "Cartilage / Joints", prompt: "Joint spaces, articular surfaces and congruity.", placeholder: "e.g. Joint space width, articular surfaces, congruity…", limit: 600, tone: "blue" },
  { key: "softTissues", letter: "S", title: "Soft Tissue", prompt: "Swelling, fat planes, effusions and other soft tissues.", placeholder: "e.g. Soft-tissue swelling, fat pads or planes, effusion, calcification…", limit: 700, tone: "yellow" },
  { key: "impression", letter: "CI", title: "Clinical Impression", prompt: "Answer the clinical question — most important finding first.", placeholder: "e.g. A concise conclusion that answers the referral question, with any recommendation…", limit: 500, tone: "violet" },
];

export const domainTitle = (key: ReportDomain) => reportDomains.find((domain) => domain.key === key)?.title ?? key;

export type ReportSections = Partial<Record<ReportDomain, string>>;

export interface ReportContent {
  mode: ReportMode;
  /** Coach Mode: the six structured sections. */
  sections?: ReportSections;
  /** Examiner Mode: the single REPORT field. */
  text?: string;
  /** Examiner Mode: the separate CLINICAL IMPRESSION field. */
  impression?: string;
}

export type DomainRating = "Excellent" | "Very good" | "Good" | "Developing" | "Not addressed";

export interface DomainResult {
  key: ReportDomain;
  title: string;
  score: number; // rubric points awarded
  max: number; // rubric points available
  percent: number; // 0–100
  rating: DomainRating;
  comment: string;
  covered: string[];
  missed: string[];
  didWell: string[];
  improve: string[];
  suggestion: string;
  nextStep: string;
  article: string;
  /** Added by the server's AI marking (regional checklist, advice only). */
  checklist?: string[];
}

export interface FeedbackResult {
  engine: string;
  score: number;
  grade: "HD" | "D" | "C" | "P" | "N";
  gradeLabel: string;
  summary: string;
  wordCount: number;
  domains: DomainResult[];
  termsUsed: string[];
  termsMissed: string[];
  discouraged: string[];
  strengths: string[];
  improvements: string[];
  recommendedArticles: string[];
  whyItMatters: CaseItem["whyItMatters"] | null;
}

const domainKeywords: Record<ReportDomain, string[]> = {
  adequacy: ["projection", "view", "pa", "ap", "lateral", "oblique", "mortise", "rotat", "exposure", "expos", "penetrat", "inspir", "position", "adequa", "collimat", "artefact", "diagnostic", "quality", "weight", "erect", "horizontal", "limit"],
  alignment: ["align", "displace", "angulat", "sublux", "dislocat", "lordos", "trachea", "mediastin", "congruen", "malalign", "translat", "line", "shift", "varus", "valgus", "tilt", "mortise", "position"],
  bones: ["bone", "cortex", "cortic", "fractur", "lesion", "trabecul", "osteo", "density", "rib", "clavicl", "radius", "ulna", "humer", "femur", "femor", "tibia", "fibula", "malleol", "lucen", "sclero", "periost", "spur", "plateau", "styloid"],
  cartilage: ["joint", "space", "articul", "cartilag", "effusion", "narrow", "erosion", "congru", "compartment", "costophrenic", "angle", "incongru"],
  softTissues: ["soft", "tissue", "swell", "lung", "pleura", "effusion", "opacit", "consolidat", "air", "fat", "pad", "emphysema", "pneumothorax", "heart", "cardiac", "hila", "oedema", "calcif", "bursa", "plane"],
  impression: ["impression", "conclusion", "keeping", "consistent", "suggest", "likely", "acute", "recommend", "correlat", "differential", "diagnos", "summary", "fractur", "review", "follow"],
};

const domainTips: Record<ReportDomain, string> = {
  adequacy: "State the projections provided, then comment on positioning, rotation and exposure — and any limitation of the study.",
  alignment: "Describe alignment explicitly using the relevant lines or relationships, and say so clearly when it is normal.",
  bones: "Trace every cortex in a fixed order and comment on fractures, focal lesions and bone density.",
  cartilage: "Comment on the joint spaces and articular surfaces, including congruity, narrowing or effusion.",
  softTissues: "Review the soft tissues, fat planes and (on a chest) the lungs and pleura, stating relevant negatives.",
  impression: "Finish with a concise impression that answers the clinical question — most important finding first, then any recommendation.",
};

export const domainArticles: Record<ReportDomain, string> = {
  adequacy: "technical-adequacy",
  alignment: "systematic-chest-review",
  bones: "mechanisms-of-injury",
  cartilage: "precise-language",
  softTissues: "airspace-opacity",
  impression: "clear-impression",
};

const synonyms: Record<string, string[]> = {
  opacity: ["opacit", "density", "consolidat", "airspace"],
  obscured: ["obscur", "loss", "effac", "silhouet"],
  fracture: ["fractur", "break"],
  displacement: ["displac", "shift", "translat"],
  angulation: ["angulat", "tilt"],
  narrowing: ["narrow", "loss", "reduc"],
  osteophytes: ["osteophyt", "spur"],
  normal: ["normal", "unremarkable", "within"],
  sharp: ["sharp", "clear"],
  preserved: ["preserv", "maintain", "normal"],
  maintained: ["maintain", "preserv", "normal", "intact"],
  intact: ["intact", "normal", "unremarkable"],
  unremarkable: ["unremarkable", "normal", "intact"],
  correlation: ["correlat"],
  orthopaedic: ["orthop"],
  recommended: ["recommend", "suggest", "advis"],
  elevated: ["elevat", "raised", "displac", "sail"],
  lipohaemarthrosis: ["lipohaem", "lipohem", "fat-fluid"],
  dislocation: ["dislocat"],
  swelling: ["swell", "oedema", "edema"],
  effusion: ["effusion"],
  congruent: ["congru"],
  limited: ["limit"],
  weight: ["weight", "standing", "erect"],
};

export const discouragedTerms = ["shadow", "nothing abnormal", "looks fine", "looks normal", "x-ray is fine", "looks ok", "broken"];

const stopwords = new Set(["with", "from", "that", "this", "than", "into", "rather", "used", "noted", "identified", "recognized", "recognised", "indicating", "evaluation", "assessment", "were", "have", "there", "their", "which", "where", "when", "also", "such", "should", "within", "present", "seen", "demonstrated", "visible", "suggested", "level", "other", "degrees"]);

export function normalise(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9<>.%\s/-]/g, " ").replace(/\s+/g, " ").trim();
}

function words(text: string) {
  return normalise(text).split(/[\s/-]+/).filter(Boolean);
}

export function countWords(text: string) {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function stemOf(word: string) {
  return word.length > 6 ? word.slice(0, 6) : word;
}

function significantTokens(phrase: string) {
  return phrase
    .replace(/[()'"’]/g, " ")
    .split(/[\s/,;:.]+/)
    .filter((token) => (token.length >= 4 && !/\d/.test(token)) || /^[A-Z]{2,4}$/.test(token))
    .map((token) => token.toLowerCase())
    .filter((token) => !stopwords.has(token));
}

function makeMatcher(text: string) {
  const reportWords = words(text);
  const joined = ` ${normalise(text)} `;
  return (token: string) => {
    if (token.includes("-")) return joined.includes(token) || joined.includes(token.replace(/-/g, " ")) || joined.includes(token.replace(/-/g, ""));
    const candidates = synonyms[token] ?? [stemOf(token)];
    return candidates.some((stem) => (stem.includes("-") ? joined.includes(stem) : reportWords.some((word) => word.startsWith(stem))));
  };
}

function phraseCovered(phrase: string, has: (token: string) => boolean) {
  const tokens = significantTokens(phrase);
  if (!tokens.length) return false;
  return tokens.filter(has).length / tokens.length >= 0.6;
}

const headingPattern = /^(adequacy|alignment|bones?|cartilage(?:\s*\/\s*joints?)?|joints?|soft\s*tissues?|clinical impression|impression|conclusion)\s*[:\-]?\s*/i;

function headingDomain(heading: string): ReportDomain {
  const value = heading.toLowerCase();
  if (value.startsWith("adequacy")) return "adequacy";
  if (value.startsWith("alignment")) return "alignment";
  if (value.startsWith("bone")) return "bones";
  if (value.startsWith("cartilage") || value.startsWith("joint")) return "cartilage";
  if (value.startsWith("soft")) return "softTissues";
  return "impression";
}

/** Splits a free-text (Examiner Mode) report into AABCS sections using headings when present. */
export function splitReport(text: string): { sections: ReportSections; structured: boolean } {
  const sections: ReportSections = {};
  let current: ReportDomain | null = null;
  let structured = false;
  for (const line of text.split(/\n/)) {
    const match = line.trim().match(headingPattern);
    if (match) {
      current = headingDomain(match[1]);
      structured = true;
      const rest = line.trim().slice(match[0].length);
      sections[current] = `${sections[current] ?? ""} ${rest}`.trim();
    } else if (current) {
      sections[current] = `${sections[current] ?? ""} ${line}`.trim();
    }
  }
  return { sections, structured };
}

function domainHits(domain: ReportDomain, text: string) {
  const reportWords = words(text);
  return domainKeywords[domain].filter((keyword) => reportWords.some((word) => (keyword.length <= 3 ? word === keyword : word.startsWith(keyword))));
}

/** 0–1: how well a section is written as a section (relevant vocabulary and enough detail). */
function sectionQuality(domain: ReportDomain, text: string) {
  const count = words(text).length;
  if (!count) return 0;
  const hits = Math.min(domainHits(domain, text).length, 3);
  return Math.min(1, 0.4 + hits * 0.15 + (count >= 10 ? 0.075 : 0) + (count >= 20 ? 0.075 : 0));
}

function ratingFor(percent: number, addressed: boolean): DomainRating {
  if (!addressed) return "Not addressed";
  if (percent >= 85) return "Excellent";
  if (percent >= 70) return "Very good";
  if (percent >= 55) return "Good";
  return "Developing";
}

function gradeFor(score: number): Pick<FeedbackResult, "grade" | "gradeLabel"> {
  if (score >= 85) return { grade: "HD", gradeLabel: "High Distinction" };
  if (score >= 75) return { grade: "D", gradeLabel: "Distinction" };
  if (score >= 65) return { grade: "C", gradeLabel: "Credit" };
  if (score >= 50) return { grade: "P", gradeLabel: "Pass" };
  return { grade: "N", gradeLabel: "Not yet competent" };
}

/** The submitted report as plain text (used for marking and word counts). */
export function reportText(content: ReportContent) {
  if (content.mode === "exam") return [content.text ?? "", content.impression ?? ""].join("\n");
  return reportDomains.map((domain) => content.sections?.[domain.key] ?? "").join("\n");
}

function examSections(content: ReportContent) {
  const body = content.text ?? "";
  const { sections, structured } = splitReport(body);
  const result: ReportSections = {};
  for (const domain of reportDomains) {
    if (domain.key === "impression") continue;
    // Unstructured reports: a domain counts as addressed when the body uses its vocabulary.
    result[domain.key] = structured ? sections[domain.key] ?? "" : domainHits(domain.key, body).length ? body : "";
  }
  result.impression = [sections.impression ?? "", content.impression ?? ""].join(" ").trim();
  return { sections: result, structured };
}

export function assessReport(caseItem: CaseItem, content: ReportContent): FeedbackResult {
  const fullText = reportText(content);
  const has = makeMatcher(fullText);
  const wordCount = countWords(fullText);
  const exam = content.mode === "exam" ? examSections(content) : null;
  const sections = exam ? exam.sections : content.sections ?? {};

  const termsUsed = caseItem.acceptedTerminology.filter((term) => phraseCovered(term, has));
  const termsMissed = caseItem.acceptedTerminology.filter((term) => !termsUsed.includes(term));
  const lowered = ` ${normalise(fullText)} `;
  const discouraged = discouragedTerms.filter((term) => lowered.includes(` ${term} `));

  const domains: DomainResult[] = reportDomains.map((meta) => {
    const rubric = caseItem.rubric[meta.key];
    const text = sections[meta.key] ?? "";
    const addressed = words(text).length > 0;
    const quality = sectionQuality(meta.key, text);
    // Key findings are credited wherever they appear in the report, but an empty section scores 0.
    const sectionHas = meta.key === "impression" ? makeMatcher(text) : has;
    const covered = rubric.keyPoints.filter((point) => phraseCovered(point, sectionHas));
    const missed = rubric.keyPoints.filter((point) => !covered.includes(point));
    const coverage = rubric.keyPoints.length ? covered.length / rubric.keyPoints.length : quality;
    const score = addressed ? Math.round(rubric.maxPoints * (0.7 * coverage + 0.3 * quality)) : 0;
    const percent = Math.round((score / Math.max(rubric.maxPoints, 1)) * 100);
    const rating = ratingFor(percent, addressed);

    const didWell: string[] = covered.map((point) => `Reported: ${point}`);
    if (quality >= 0.85) didWell.push("Clear, systematic description using appropriate vocabulary");
    const improve: string[] = missed.map((point) => `Not yet reported: ${point}`);
    if (addressed && quality < 0.6) improve.push("Add more specific detail to this section");
    if (!addressed) improve.push(`The ${meta.title.toLowerCase()} section was left blank`);

    const comment = !addressed
      ? `This section was not addressed. ${domainTips[meta.key]}`
      : percent >= 85 ? "Clear and complete. You described the key elements this section should cover."
      : percent >= 55 ? "A good foundation. Review the missing points below to make this section complete."
      : "This section needs development. Work through it systematically and compare it with the reference report.";

    return {
      key: meta.key, title: meta.title, score, max: rubric.maxPoints, percent, rating, comment, covered, missed,
      didWell, improve, suggestion: domainTips[meta.key],
      nextStep: missed.length || !addressed ? `Re-read the ${meta.title} section of the reference report, then practise it on your next case.` : "Keep this standard on your next case.",
      article: domainArticles[meta.key],
    };
  });

  const score = wordCount === 0 ? 0 : Math.min(100, domains.reduce((sum, domain) => sum + domain.score, 0));
  const { grade, gradeLabel } = gradeFor(score);
  const ranked = [...domains].sort((a, b) => b.percent - a.percent);
  const strongest = ranked[0];
  const weakest = ranked[ranked.length - 1];

  const strengths: string[] = [];
  ranked.filter((domain) => domain.percent >= 70).slice(0, 3).forEach((domain) => strengths.push(`${domain.title}: ${domain.rating.toLowerCase()} (${domain.score}/${domain.max})`));
  domains.flatMap((domain) => domain.covered.map((point) => `Identified ${point}`)).slice(0, 2).forEach((item) => strengths.push(item));
  if (termsUsed.length >= 2) strengths.push(`Used accepted terminology (${termsUsed.slice(0, 3).join(", ")})`);
  if (exam?.structured) strengths.push("Report organised under clear headings");

  const improvements: string[] = [];
  [...domains].sort((a, b) => b.max - b.score - (a.max - a.score)).forEach((domain) => {
    if (improvements.length < 3 && domain.missed[0]) improvements.push(`${domain.title}: ${domain.missed[0]}`);
  });
  domains.filter((domain) => domain.rating === "Not addressed").slice(0, 2).forEach((domain) => improvements.push(`Complete the ${domain.title.toLowerCase()} section`));
  if (exam && !exam.structured && wordCount) improvements.push("Organise your report systematically (AABCS) so nothing is missed");
  if (discouraged.length) improvements.push(`Avoid vague language such as “${discouraged[0]}” — describe what you see`);

  const articles = new Set<string>();
  ranked.slice().reverse().filter((domain) => domain.percent < 70).slice(0, 2).forEach((domain) => articles.add(domain.article));
  if (termsMissed.length > termsUsed.length || discouraged.length) articles.add("precise-language");
  caseItem.relatedArticles.forEach((slug) => articles.add(slug));

  const examiner = content.mode === "exam";
  const summary = wordCount === 0
    ? "No report content was submitted, so no marks could be awarded."
    : `${score >= 85 ? "An excellent, systematic report." : score >= 65 ? "A competent report with some gaps." : score >= 50 ? "A developing report that identifies some key features." : "This report missed important findings."} ${strongest.percent >= 55 ? `Strongest section: ${strongest.title}.` : ""} ${weakest.percent < 70 ? `${weakest.title} needs the most attention${weakest.missed[0] ? ` — e.g. ${weakest.missed[0]}` : ""}.` : ""}${examiner ? " Marked under examination conditions." : ""}`.replace(/\s+/g, " ").trim();

  const pathologyMissed = domains.some((domain) => (domain.key === "bones" || domain.key === "softTissues") && domain.percent < 50);

  return {
    engine: FEEDBACK_ENGINE,
    score, grade, gradeLabel, summary, wordCount, domains, termsUsed, termsMissed, discouraged,
    strengths: strengths.slice(0, 5), improvements: improvements.slice(0, 5),
    recommendedArticles: [...articles].slice(0, 3),
    whyItMatters: pathologyMissed ? caseItem.whyItMatters : null,
  };
}

/** Generic Coach Mode check of one section. It never gives the case answer. */
export function coachHint(domain: ReportDomain, text: string): { tone: "good" | "tip"; message: string } | null {
  const count = words(text).length;
  if (!count) return null;
  const hits = domainHits(domain, text);
  if (hits.length >= 2 && count >= 10) return { tone: "good", message: "This section covers the expected elements. Check you have stated any relevant negatives." };
  if (count < 6) return { tone: "tip", message: `Quite brief so far. ${domainTips[domain]}` };
  return { tone: "tip", message: domainTips[domain] };
}

export { domainTips };
