// Puts the results of code, the agent and the PDF together: places -> rules -> scores -> verdict (ADR 43).
import { hasQuote } from "../contract/index.ts";
import type { CheckResult, CvReport, Declined, PlaceResult, ReportPlace, ReportRule, Unbacked, Verdict } from "../contract/index.ts";
import { hashOf } from "../storage/index.ts";
import { cvCards } from "../writer/cards.ts";
import { BELOW_TOP_THIRD, NOT_CHECKED, RULE_CHECKS } from "./rules.ts";
import type { RuleCard } from "../writer/cards.ts";
import { PASS, askedAbout, fail, worst } from "./check.ts";
import type { Ask, Check, CheckContext, Outcome } from "./check.ts";
import { factChecks } from "./facts.ts";
import { checkName, declinedAt } from "./repairs.ts";
import { isEuRegion, pointersOf, textsIn, valueAt } from "./text.ts";

/** A check the agent has to judge, as it is in the work folder. */
export interface Question {
  /** null: is the text backed by the profile. */
  rule: string | null;
  place: string;
  /** The text at the place, or what the check is about. */
  about: string | null;
  results: CheckResult[];
  /** Where a verdict is kept. */
  key: string;
  /** The hash of what is judged, and for a question whether something is there the hash without the text. */
  sha256: string;
  exists_sha256: string | null;
  /** The texts a quote can come from. */
  texts: string[];
  /** Without a place of its own a failure is found by its quote only. */
  needs_quote: boolean;
}

/** A check with its question, when the agent has to judge it. */
export interface PlannedCheck extends Check {
  question: Question | null;
  /** Decision that takes the check out by its refs. */
  overridden: string | null;
}

/** The checks of a CV. `inputs`: hash of what the verdicts depend on besides the text (vacancies, profile). */
export function planChecks(context: CheckContext, cards: RuleCard[], inputs: string): PlannedCheck[] {
  const defaults = { at: [], whole: false, units: [], requirements: [], code: null, ask: null, pdf: null, factual: false };
  const byRule = cards.flatMap(({ id }) => {
    const parts = RULE_CHECKS[id]?.places(context);
    if (!parts) throw new Error(`The card ${id} has no check in src/validator/rules.ts`);
    return parts.map((part): Check => ({ ...defaults, ...part, rule: id }));
  });
  const everything = textsIn(context.cv);
  const overrides = (context.profile.decisions ?? []).filter(({ kind }) => kind === "override");
  return [...factChecks(context), ...byRule].map((check): PlannedCheck => {
    const own = overrides.filter(({ rule }) => rule === check.rule);
    const byRefs = own.find(({ refs }) => refs?.some((ref) => check.units.includes(ref)));
    if (byRefs) return { ...check, ask: null, question: null, overridden: byRefs.id };
    const bySubject = own.filter(({ refs }) => !refs);
    const failed = check.code?.result === "fail";
    const settled = failed || check.code?.result === "not_applicable";
    // A failure of code or of the PDF is asked about only when a decision without refs may cover it.
    const onlyCover = failed || (!check.ask && check.pdf !== "pending" && check.pdf?.result === "fail");
    const covering: Ask = { scope: check.at.map((place) => valueAt(context.cv, place)), hint: "Code has failed it. Does a decision of the candidate cover this place?" };
    const ask = onlyCover && bySubject.length > 0 ? covering : settled ? null : check.ask;
    if (!ask) return { ...check, ask, question: null, overridden: null };
    const card = cards.find(({ id }) => id === check.rule);
    const { place } = check;
    const isPointer = place.startsWith("/");
    const judged = { inputs, card: card ? [card.fields.Rule, card.fields.Check, card.fields.Limits] : null, judge: check.rule ? RULE_CHECKS[check.rule]?.judge : null, hint: ask.hint ?? null, covering: ask === covering, decisions: bySubject.map(({ id }) => id) };
    const texts = textsIn(ask.scope);
    const text = isPointer ? textAt(context.cv, place) : null;
    const question: Question = {
      rule: check.rule,
      place,
      // The start is enough to find the text again; a fact is judged word by word.
      about: [check.rule !== null && text !== null && text.length > 70 ? `${text.slice(0, 70)}…` : text, ask.hint].filter((part) => part).join(" | ") || null,
      results: [...(ask === covering ? [] : (["pass"] as const)), "fail", ...(ask.allow ?? []), ...(bySubject.length > 0 ? (["overridden"] as const) : [])],
      // A text may move; which of its numbers is meant may not.
      key: [check.rule ?? "FACT", checkName(place)].filter((part) => part !== null).join(" "),
      sha256: hashOf({ ...judged, scope: ask.scope }),
      exists_sha256: ask.exists ? hashOf({ ...judged, scope: "any" }) : null,
      texts: texts.length > 0 ? texts : everything,
      needs_quote: check.at.length === 0,
    };
    return { ...check, ask, question, overridden: null };
  });
}

/** The text of an entry, for a list of the checks; null for a section or a job. */
function textAt(cv: unknown, place: string): string | null {
  const text = valueAt(cv, `${place}/text`);
  return typeof text === "string" ? text : null;
}

/** The kept verdict that still holds for a question. */
export function verdictFor({ key, sha256, exists_sha256, texts }: Question, verdicts: Verdict[]): Verdict | undefined {
  return verdicts.find(
    (verdict) =>
      verdict.key === key &&
      (verdict.sha256 === sha256 || (verdict.sha256 === exists_sha256 && (verdict.quote === null || texts.some((text) => hasQuote(text, verdict.quote ?? ""))))),
  );
}

/** Where a verdict is kept: "it is there" and "it does not apply" hold when another text changes. */
export function verdictHash({ sha256, exists_sha256 }: Question, result: CheckResult, quote: string | null): string {
  return exists_sha256 !== null && ((result === "pass" && quote !== null) || result === "not_applicable") ? exists_sha256 : sha256;
}

export interface Evaluation extends Pick<CvReport, "verdict" | "preliminary" | "scores" | "warnings" | "unbacked" | "rules" | "page_excess"> {
  /** The verdicts in use. */
  used: Verdict[];
}

/** The places of the lines that hold a quote; when no line does, of the other texts (a name, a school). */
function quotedAt({ lines, cv }: CheckContext, quote: string | null): string[] {
  if (quote === null) return [];
  const found = lines.filter(({ text }) => hasQuote(text, quote)).map(({ at }) => at);
  return found.length > 0 ? found : pointersOf(cv).filter(([, text]) => hasQuote(text, quote)).map(([at]) => at);
}

/** The fields of a unit whose question is about the fact a rule misses. A question with a requirement names it itself. */
const RESULT_FIELDS = ["result", "number", "number_context", "measure", "how", "own_part"];
const ASKED_FIELDS: Record<string, string[]> = {
  "GEN-12": RESULT_FIELDS,
  "EXP-02": RESULT_FIELDS,
  "EXP-03": ["roles"],
  "EXP-04": ["number_context"],
  "EXP-06": RESULT_FIELDS,
  "SUM-02": ["industry", "market_types"],
};

function placeResult(check: PlannedCheck, context: CheckContext, verdicts: Verdict[], declined: Declined[], used: Set<Verdict>): ReportPlace {
  const base = { place: check.place, whole: check.whole };
  const at = (extra: string[] = []): string[] | null => {
    const places = [...new Set([...extra, ...check.at])];
    return places.length > 0 ? places : null;
  };
  if (check.overridden) return { ...base, at: at(), result: "overridden", checked_by: "code", quote: null, reason: `Decision ${check.overridden} of the candidate.` };
  const verdict = check.question ? verdictFor(check.question, verdicts) : undefined;
  if (check.question && !verdict) throw new Error(`No verdict for ${check.question.key} at ${check.place}`);
  if (verdict) used.add(verdict);
  if (verdict?.result === "overridden") return { ...base, at: at(), result: "overridden", checked_by: "agent", quote: verdict.quote, reason: verdict.reason };
  const outcomes: (Outcome & { checked_by: ReportPlace["checked_by"] })[] = [
    ...(check.code ? [{ ...check.code, checked_by: "code" as const }] : []),
    ...(verdict ? [{ ...verdict, checked_by: "agent" as const }] : []),
    ...(check.pdf === "pending" ? [{ result: "pending" as const, quote: null, reason: "Needs the PDF.", checked_by: "pdf" as const }] : check.pdf ? [{ ...check.pdf, checked_by: "pdf" as const }] : []),
  ];
  const { result, quote, reason, checked_by } = worst(outcomes) ?? { ...PASS, checked_by: "code" as const };
  const places = at(result === "fail" && !check.place.startsWith("/") ? quotedAt(context, quote) : check.whole && result === "fail" ? quotedAt(context, quote).filter((place) => place.startsWith(check.place)) : []);
  // The writer or the humanizer answered that a fact is missing: a question for the candidate, not a pass.
  const byWriter = checked_by === "agent" ? check.factual !== false : checked_by === "code" && check.factual === "also_code";
  const byHumanizer = check.rule?.startsWith("STYLE-") ?? false;
  const answer = result === "fail" && places && (byWriter || byHumanizer) ? declinedAt(declined, context.cv, byWriter ? "writer" : "humanizer", check.rule, places, checkName(check.place)) : undefined;
  if (answer) {
    const asked = check.units.some((unit) => context.asked.some((entry) => entry.unit === unit && (ASKED_FIELDS[check.rule ?? ""] ?? []).includes(entry.field ?? ""))) || check.requirements.some((requirement) => askedAbout(context.asked, { requirement }));
    return { ...base, at: places, result: asked ? "missing_fact" : "not_asked", checked_by, quote, reason: `${reason ?? ""} The ${answer.by}: ${answer.reason}`.trim() };
  }
  if (result === "pass" && check.exact !== undefined) {
    return { ...base, at: at(quotedAt(context, quote)), result: "partial", checked_by, quote, reason: `Only in another form: add the exact wording "${check.exact}" once, where it reads naturally.` };
  }
  return { ...base, at: places, result, checked_by, quote, reason };
}

/** What a place adds to the value of its rule; the other results are left out. */
const VALUES: Partial<Record<PlaceResult, number>> = { pass: 1, partial: 0.5, fail: 0, missing_fact: 0, not_asked: 0 };

/** The result of a rule from those of its places. */
function ruleResult(places: ReportPlace[]): Pick<ReportRule, "result" | "value"> {
  const tests = places.filter(({ whole }) => whole);
  const single = places.filter(({ whole }) => !whole);
  const hard = worst(tests);
  if (hard && ["fail", "not_asked", "missing_fact"].includes(hard.result)) return { result: hard.result, value: 0 };
  const counted = single.filter(({ result }) => VALUES[result] !== undefined);
  const sum = counted.reduce((total, { result }) => total + (VALUES[result] ?? 0), 0);
  if (sum < counted.length) {
    return sum > 0 ? { result: "partial", value: Math.round((100 * sum) / counted.length) / 100 } : { result: worst(counted)?.result ?? "fail", value: 0 };
  }
  if (places.some(({ result }) => result === "pending")) return { result: "pending", value: null };
  if (counted.length > 0 || tests.some(({ result }) => result === "pass")) return { result: "pass", value: 1 };
  return { result: places.some(({ result }) => result === "overridden") ? "overridden" : "not_applicable", value: null };
}

/** GEN-05: the rules about the top of the CV together, and their place on the printed page. */
const UMBRELLA = ["HEADER-01", "HEADER-02", "HEADER-03", "SUM-01", "EXP-01"];

function umbrella(rendered: ReportPlace[], rules: ReportRule[]): Pick<ReportRule, "result" | "value" | "places"> {
  const failed = rules
    .filter(({ rule, places }) => UMBRELLA.includes(rule) && places?.some(({ result }) => result === "fail"))
    .map(({ rule }): ReportPlace => ({ place: rule, at: null, whole: true, result: "fail", checked_by: "code", quote: null, reason: `${rule} fails.` }));
  const places = [...failed, ...rendered];
  const { result, value } = ruleResult(places);
  return result === "pass" && places.some(({ place }) => place === BELOW_TOP_THIRD) ? { result: "partial", value: 0.5, places } : { result, value, places };
}

const MAX_PDF_BYTES = 2_500_000;

/** LAYOUT-03 of the PDF creator (#5): real text in a small file. It has no card here and counts in the verdict only. */
function layout({ pdf }: CheckContext): ReportRule {
  const outcome = (): Outcome => {
    if (!pdf) return { result: "pending", quote: null, reason: "Needs the PDF." };
    const difference = pdf.text.differences?.[0];
    if (!pdf.text.matches_cv) return fail(`The text of the PDF is not that of the CV${difference ? `: expected "${difference.expected}", found "${difference.found}"` : ""}.`);
    if (pdf.pdf.size_bytes >= MAX_PDF_BYTES) return fail(`The file has ${pdf.pdf.size_bytes} bytes, the limit is 2.5 MB.`);
    const font = pdf.pdf.fonts?.find(({ embedded }) => !embedded);
    return font ? fail(`The font ${font.name} is not embedded.`) : PASS;
  };
  const place: ReportPlace = { place: "pdf", at: null, whole: true, checked_by: "pdf", ...outcome() };
  return { rule: "LAYOUT-03", title: "The PDF holds real text and is small", set: "layout", weight: 1, ...ruleResult([place]), places: [place] };
}

function score(rules: ReportRule[]): number | null {
  const counted = rules.filter(({ value }) => value !== null);
  const total = counted.reduce((sum, { weight }) => sum + weight, 0);
  return total === 0 ? null : Math.round((100 * counted.reduce((sum, { weight, value }) => sum + weight * (value ?? 0), 0)) / total);
}

/** The cards that are checked: every card about the text of a CV but the one for the letter. */
export const checkedCards = (root?: string): RuleCard[] => cvCards(root).filter(({ id }) => !NOT_CHECKED.includes(id));

/** Every question must have a verdict. */
export function evaluate(checks: PlannedCheck[], context: CheckContext, cards: RuleCard[], verdicts: Verdict[], declined: Declined[]): Evaluation {
  const used = new Set<Verdict>();
  const results = checks.map((check) => ({ rule: check.rule, place: placeResult(check, context, verdicts, declined, used) }));
  const unbacked = results.flatMap(({ rule, place }): Unbacked[] =>
    rule === null && place.result === "fail" ? [{ place: place.place, quote: place.quote, reason: place.reason ?? "", checked_by: place.checked_by }] : [],
  );
  const eu = isEuRegion(context.profile.search.region);
  const rules = cards.map(({ id, title, weight, file }): ReportRule => {
    const places = results.filter(({ rule }) => rule === id).map(({ place }) => place);
    const own = weight ?? 0;
    return {
      rule: id,
      title,
      set: file.startsWith("style/") ? "style" : "cv",
      // GEN-09: in the EU the human reader comes first.
      weight: eu && ["GEN-04", "GEN-12"].includes(id) ? Math.min(0.95, Math.round(own * 120) / 100) : own,
      ...ruleResult(places),
      places,
    };
  });
  const top = rules.find(({ rule }) => rule === "GEN-05");
  if (top) Object.assign(top, umbrella(top.places ?? [], rules));
  rules.push(layout(context));

  const { cv, lines, thresholds, pdf } = context;
  const scores = { cv: score(rules.filter(({ set }) => set === "cv")), style: score(rules.filter(({ set }) => set === "style")) };
  const skills = cv.skills?.length ?? 0;
  const long = pdf ? [] : lines.filter(({ kind, text }) => kind === "bullet" && text.length > 2 * thresholds.line_characters);
  const summary = cv.summary.reduce((sum, { text }) => sum + Math.ceil(text.length / thresholds.line_characters), 0);
  const warnings = [
    ...(eu && scores.style !== null && scores.style < thresholds.style_score_warning_in_the_eu ? [`The style score is ${scores.style}: in the EU signs of AI writing cost more.`] : []),
    ...(skills > thresholds.many_skills ? [`${skills} skills: a human reader takes in about ten.`] : []),
    ...long.map(({ at, text }) => `${at} is probably longer than two lines (${text.length} characters).`),
    ...(!pdf && summary > 4 ? [`The summary probably takes ${summary} lines, four at most.`] : []),
  ];
  const failed = rules.some(({ weight, result }) => weight === 1 && result === "fail");
  const excess = pdf?.page_limit.excess ?? null;
  return {
    verdict: unbacked.length > 0 ? "blocked" : failed ? "failed" : "passed",
    preliminary: rules.some(({ result, places }) => result === "pending" || places?.some((place) => place.result === "pending")),
    scores,
    warnings: warnings.length > 0 ? warnings : null,
    unbacked: unbacked.length > 0 ? unbacked : null,
    rules: rules.map((rule) => ({ ...rule, places: rule.places && rule.places.length > 0 ? rule.places : null })),
    page_excess: excess && { pages: excess.pages, lines: excess.lines, height_mm: excess.height_mm },
    used: [...used],
  };
}
