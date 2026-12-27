// The words of the ranking: what an estimate by code and a reading by Claude say about a vacancy, the state of the
// reading, and the market map. An estimate never sounds like a judgement. No DOM, so it is tested in Node.
import { counted, formatWord, languageName, listed } from "./search-view.js";
import { yearsText } from "./found-view.js";

/** @import { FitBand } from "../../../vacancy-search/src/contract/index.ts" */
/** @import { MarketMap, MarketSkill } from "../../../vacancy-search/src/rank/index.ts" */
/** @import { FitSkill } from "../../../vacancy-search/src/rank/index.ts" */
/** @import { ReadingState } from "../readings.ts" */
/** @import { AssessmentView, EstimateView, RankedView, RankingView } from "../rank/index.ts" */

/** @typedef {{ label: string, tone: "" | "good" | "warn", kind: string, reason: string }} RowWords `kind` says who judged. */

const IN_COMMON = /** @type {Record<FitBand, string>} */ ({ good: "Many skills in common", possible: "Some skills in common", poor: "Few skills in common" });
const JUDGED = /** @type {Record<FitBand, string>} */ ({ good: "Good fit", possible: "Possible", poor: "Poor fit" });

export const READ_CV = "Start Claude Code in the folder of the project and write: “Read my CV my-cv/cv.pdf into the profile.”";
export const ADD_SKILL = "This only means that your profile does not name it. If you have it, add it: start Claude Code in the folder of the project and write, for example, “Add to my profile: I have worked with GraphQL at Acorn.”";
/** The profile has no field for it. */
export const CHECK_WORK_PERMIT = "Whether you may work in this country: your profile does not say.";

const regions = new Intl.DisplayNames("en", { type: "region" });
/** @param {string[]} codes */
const places = (codes) => listed(codes.map((code) => regions.of(code) ?? code));

/** @param {string[]} names @param {number} most */
const some = (names, most) => (names.length > most + 1 ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : listed(names));

/** What makes an estimate lower, a part of a sentence each. @param {EstimateView} estimate */
export function lowerings({ lowered_by, title, missing_in_title, country, work_format, language, years }) {
  const own = `(your profile has ${years.own})`;
  /** @type {Record<string, string>} */
  const words = {
    title: title === "other" ? "the title is of another kind of work" : "the title is not quite one you look for",
    title_skill: `your profile does not name ${listed(missing_in_title ?? [])}, which is in the title`,
    must_have: "the text insists on skills that your profile does not name",
    country: country.asked ? `the ${country.asked.length === 1 ? "country is" : "countries are"} ${places(country.asked)}` : "it is not in a country you named",
    work_format: work_format ? `the work is ${work_format === "on_site" ? "in the office" : formatWord(work_format)}` : "the work format is another one",
    language: `the text is in ${language.asked ? languageName(language.asked) : "another language"} (${language.level ? `your level is ${language.level}` : "not in your profile"})`,
    years: `it asks for ${years.asked ? yearsText(years.asked) : "more years"} ${own}`,
    less_experience: `it is for people with ${years.asked ? yearsText(years.asked) : "fewer years"} ${own}`,
  };
  return (lowered_by ?? []).flatMap((what) => words[what] ?? []);
}

/** @param {EstimateView} estimate @returns {RowWords} */
function estimateWords(estimate) {
  const { in_common, has_own_skills, covered, missing } = estimate;
  const lower = lowerings(estimate);
  const common = covered && `In common: ${some(covered.map(({ name }) => name), 4)}.`;
  const skills =
    !has_own_skills ? "Your profile names no skills yet."
    : in_common === null ? `${common ? `${common} ` : ""}The text names few skills, so this is only a guess.`
    : common ? common
    : `Your profile names none of ${some((missing ?? []).map(({ name }) => name), 3)}.`;
  return {
    label: in_common ? IN_COMMON[in_common] : "Hard to tell",
    tone: in_common === "good" && lower.length === 0 ? "good" : "",
    kind: "Estimate",
    reason: `${skills}${lower.length > 0 ? ` Lower in the list because ${listed(lower)}.` : ""}`,
  };
}

/** What Claude is given of the profile can also change with an update. @param {NonNullable<AssessmentView["outdated"]>} outdated */
const changed = ({ vacancy, candidate }) => (vacancy && candidate ? "the vacancy and your profile or this program changed" : vacancy ? "the vacancy changed" : "your profile or this program changed");

/** The label and the reason of a row; null without a profile. @param {RankedView | undefined} ranked @returns {RowWords | null} */
export function rowWords(ranked) {
  if (!ranked?.estimate) return null;
  const { assessment } = ranked;
  if (!assessment) return estimateWords(ranked.estimate);
  const { fit, reason, outdated } = assessment;
  return { label: JUDGED[fit], tone: outdated || fit === "poor" ? "" : fit === "good" ? "good" : "warn", kind: outdated ? `Read by Claude before ${changed(outdated)}` : "Read by Claude", reason };
}

/** @param {{ state: MarketSkill["state"], through: string[] | null }} skill */
export function stateText({ state, through }) {
  switch (state) {
    case "backed":
      return "In your profile";
    case "named":
      return "In your profile, without work that shows it";
    case "implied":
      return through ? `Follows from ${listed(through)}` : "Follows from another skill";
    case "not_in_profile":
      return "Not in your profile";
    case null:
      return "";
  }
}

/** A condition of a vacancy. @typedef {{ answer: "fits" | "stops" | "check", text: string, quote: string | null }} Condition */

/**
 * What an opened vacancy says above its text.
 * @typedef {object} FitDetails
 * @property {string} note How this is known.
 * @property {string[]} covered
 * @property {string[]} missing
 * @property {string[]} alternatives Not needed: the profile has another one of the same choice.
 * @property {Condition[]} conditions
 */

/** Said by the lists of skills already. @type {Set<string>} */
const SKILL_REASONS = new Set(["title_skill", "must_have"]);
/** The strong ones first. @type {FitSkill["strength"][]} */
const STRENGTHS = ["must_have", "required", "mentioned", "alternative", "nice_to_have"];
/** @type {Partial<Record<FitSkill["strength"], string>>} */
const STRENGTH_WORDS = { must_have: "must-have", nice_to_have: "nice to have" };

/** @param {{ name: string, strength: FitSkill["strength"], note?: string }[]} skills @returns {string[]} */
const skillLines = (skills) =>
  skills
    .toSorted((a, b) => STRENGTHS.indexOf(a.strength) - STRENGTHS.indexOf(b.strength))
    .map(({ name, strength, note }) => {
      const notes = [STRENGTH_WORDS[strength], note].filter(Boolean);
      return notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
    });

const ANSWERS = /** @type {const} */ ({ yes: "stops", no: "fits", unknown: "check" });
export const ANSWER_WORDS = /** @type {Record<Condition["answer"], [string, "good" | "warn" | "bad"]>} */ ({ stops: ["Does not fit your profile", "bad"], check: ["Check this", "warn"], fits: ["Fits your profile", "good"] });
const ORDER = /** @type {Condition["answer"][]} */ (["stops", "check", "fits"]);

/** @param {RankedView | undefined} ranked @returns {FitDetails | null} null without a profile */
export function fitDetails(ranked) {
  if (!ranked?.estimate) return null;
  const { estimate, assessment } = ranked;
  /** @type {Condition[]} */
  let conditions;
  if (assessment) {
    conditions = (assessment.restrictions ?? []).map(({ text, quote, stops }) => ({ answer: ANSWERS[stops], text, quote }));
    const { outdated } = assessment;
    return {
      note: outdated ? `Claude read this vacancy before ${changed(outdated)}, so this may be wrong now.` : "Claude has read this vacancy.",
      covered: (assessment.covered ?? []).map(({ requirement, shown_by }) => (shown_by.length > 0 ? `${requirement} (${shown_by.join(", ")})` : requirement)),
      missing: assessment.missing ?? [],
      alternatives: [],
      conditions: conditions.sort((a, b) => ORDER.indexOf(a.answer) - ORDER.indexOf(b.answer)),
    };
  }
  const { covered, missing, alternatives, country, language } = estimate;
  const lower = lowerings({ ...estimate, lowered_by: (estimate.lowered_by ?? []).filter((what) => !SKILL_REASONS.has(what)) });
  conditions = lower.map((text) => ({ answer: "stops", text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`, quote: null }));
  if (country.suits === "unknown" && country.asked) conditions.push({ answer: "check", text: `Whether you want to work in ${places(country.asked)}: your profile does not say it clearly.`, quote: null });
  if (language.suits === "unknown" && language.asked) conditions.push({ answer: "check", text: `${languageName(language.asked)}, the language of the text: your profile does not say how well you know it.`, quote: null });
  conditions.push({ answer: "check", text: CHECK_WORK_PERMIT, quote: null });
  return {
    note: "This is an estimate from the names of skills. Claude has not read this vacancy.",
    covered: skillLines((covered ?? []).map((skill) => ({ ...skill, note: skill.state === "backed" ? "" : stateText(skill).replace(/^In your profile, /, "").replace(/^F/, "f") }))),
    missing: skillLines(missing ?? []),
    alternatives: alternatives ?? [],
    conditions,
  };
}

/**
 * Whether the vacancies that are on the page already look the same and stand in the same order in both rankings.
 * @param {RankingView | null} before @param {RankingView} now @param {Set<string>} known
 * @param {boolean} showsSimilarity Otherwise only the fit counts: each taken vacancy changes what is similar.
 */
export function isSameFor(before, now, known, showsSimilarity) {
  if (!before || before.profile !== now.profile) return false;
  const pick = (/** @type {RankingView} */ { vacancies, by_similarity, examples }) => {
    const shown = vacancies.filter(({ id }) => known.has(id));
    return JSON.stringify(showsSimilarity ? [shown, by_similarity?.filter((id) => known.has(id)) ?? null, examples.map(({ id, title, company }) => [id, title, company])] : shown.map(withoutSimilarity));
  };
  return pick(before) === pick(now);
}

/** What a row shows when similarity is not asked for. @param {RankedView} ranked */
export const withoutSimilarity = (ranked) => ({ ...ranked, similarity: null, same_as: null });

// The reading by Claude

/** Without a new result for so long, the page stops waiting. */
export const SILENT_MS = 10 * 60_000;

/**
 * `button`: null when there is nothing to start. going: Claude Code works, as far as the page can know.
 * @typedef {{ state: "idle" | "going" | "silent" | "done", status: string, note: string, button: string | null, canClose: boolean }} ReadingWords
 */

/** Whether a window has shown no sign of life for too long. @param {(string | null)[]} signs Without any, nobody knows. @param {Date} date */
export function isSilentSince(signs, date) {
  const last = signs.filter((sign) => sign !== null).sort().at(-1);
  return last !== undefined && date.getTime() - Date.parse(last) > SILENT_MS;
}

/** @param {RankingView} ranking @param {ReadingState} reading @param {Date} date @returns {ReadingWords} */
export function readingWords({ profile, problem, vacancies, to_read, poor_left_out }, { started, now, touched_at }, date) {
  const canClose = now > 0;
  if (profile === "missing") return { state: "idle", status: "There is no profile yet, so nothing can be compared with you. The list is by date.", note: READ_CV, button: null, canClose };
  if (profile === "broken") return { state: "idle", status: "Your profile cannot be read, so the list is by date.", note: problem ?? "", button: null, canClose };
  const read = vacancies.flatMap(({ assessment }) => assessment ?? []);
  const outdated = read.filter((one) => one.outdated).length;
  const known = read.length === 0 ? "The order is an estimate from the names of skills." : `Claude has read ${read.length.toLocaleString("en")} of ${counted(vacancies.length, "vacancy", "vacancies")}${outdated > 0 ? `, ${outdated} of them before something changed` : ""}. The others are estimates.`;
  const button = to_read > 0 ? (to_read === 1 ? "Read 1 vacancy with Claude Code" : `Read the best ${to_read} with Claude Code`) : null;
  const note = button
    ? `Claude Code opens in its own window and uses your Claude subscription. It reads ${to_read === 1 ? "the text of 1 vacancy" : `the texts of ${to_read} vacancies`} and says what fits, what is missing and what to check.`
    : poor_left_out > 0 ? `Nothing is left to read, except ${counted(poor_left_out, "vacancy", "vacancies")} that the estimate puts last.` : "Nothing is left to read.";
  const going = { state: /** @type {const} */ ("going"), note: "The results come here in groups of up to ten. You can go on with the list meanwhile.", button: null, canClose: true };
  const elsewhere = { ...going, status: `Claude Code is reading ${counted(now, "vacancy", "vacancies")} now.` };
  const silence = `for ${SILENT_MS / 60_000} minutes`;
  const advice = "Look at the window of Claude Code. If it is closed, say so here or start again.";
  if (!started) {
    if (now > 0 && isSilentSince([touched_at], date)) return { state: "silent", status: `Claude Code took ${counted(now, "vacancy", "vacancies")} to read, and there is no result ${silence}. ${advice}`, note, button, canClose };
    return now > 0 ? elsewhere : { state: "idle", status: known, note, button, canClose };
  }
  const { since, wanted } = started;
  const fresh = read.map(({ assessed_at }) => assessed_at).filter((time) => time > since).sort();
  if (now === 0 && (to_read === 0 || (wanted > 0 && fresh.length >= wanted))) return { state: "done", status: `Done. ${known}`, note, button, canClose };
  const count = wanted > 0 ? `${Math.min(fresh.length, wanted)} of ${wanted} read` : `${fresh.length} read`;
  if (isSilentSince([fresh.at(-1) ?? since, now > 0 ? touched_at : null], date)) {
    return { state: "silent", status: `No new result ${silence}, ${count}. ${now > 0 ? advice : "Look at the window of Claude Code. If it is closed, start again."}`, note, button, canClose };
  }
  return { ...going, status: `Claude Code works in its own window: ${count}.` };
}

/** @param {boolean} hasOrder An earlier ranking is there. */
export const failureWords = (hasOrder) => `The vacancies could not be compared with your profile, so the ${hasOrder ? "order is from an earlier comparison" : "list is by date"}.`;

// The market map

export const TOP_SKILLS = 20;
/** With fewer vacancies one of them moves a number too much. */
const FEW_VACANCIES = 10;

/** How much of its track a bar fills, in percent: the full track is all vacancies. @param {number} count @param {number} total */
export const barPart = (count, total) => (total > 0 ? Math.round((100 * count) / total) : 0);

/** The most asked skills, or all of them; the general ones are apart and only with all. @param {MarketMap} market @param {boolean} isAll */
export function marketRows({ skills }, isAll) {
  const special = (skills ?? []).filter(({ is_general }) => !is_general);
  const general = (skills ?? []).filter(({ is_general }) => is_general);
  const top = special.slice(0, TOP_SKILLS);
  return { skills: isAll ? special : top, general: isAll ? general : [], more: special.length - top.length + general.length };
}

/** @param {MarketMap} market */
export function marketNotes({ vacancies, without_skills }) {
  return [
    vacancies < FEW_VACANCIES ? `There ${vacancies === 1 ? "is" : "are"} only ${counted(vacancies, "vacancy", "vacancies")}, so these numbers mean little.` : null,
    `Counted in the texts of ${counted(vacancies, "found vacancy", "found vacancies")}, without the hidden ones.`,
    without_skills > 0 ? `${without_skills.toLocaleString("en")} of them ${without_skills === 1 ? "names" : "name"} no skill we know.` : null,
  ].filter((note) => note !== null).join(" ");
}
