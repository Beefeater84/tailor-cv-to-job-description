// The words of the look-alike search: how similar a found vacancy is to the vacancies of the group, the window that
// proposes filters, and its proposal. Similarity never sounds like fit. No DOM, so it is tested in Node.
import { filterText, formOf, listed } from "./search-view.js";
import { SILENT_MS, isSilentSince } from "./rank-view.js";

/** @import { FilterProposal, SearchFilters } from "../../../vacancy-search/src/contract/index.ts" */
/** @import { ComparedExample } from "../../../vacancy-search/src/rank/index.ts" */
/** @import { RankedView } from "../rank/index.ts" */
/** @import { ProposalView, SimilarView } from "../similar/index.ts" */
/** @import { FormValues, Named } from "./search-view.js" */

const SHOWN_SKILLS = 5;
const MAX_NAME = 80;
const NAMELESS = "a vacancy of the group";

/** A title from outside can be a whole sentence. @param {string} name */
const short = (name) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).trimEnd()}…` : name);

/** @param {Pick<ComparedExample, "title" | "company"> | undefined} example */
const nameOf = (example) => short([example?.title, example?.company].filter(Boolean).join(", ") || NAMELESS);

/** Names have commas in them. @param {string[]} names */
const namesText = (names) => names.join("; ");

/** A sentence whose first words are the label. @typedef {{ label: string, isStrong: boolean, text: string }} SimilarWords */

/** The similarity in a row; null when there is nothing to compare with. @param {RankedView | undefined} ranked @param {ComparedExample[]} examples @returns {SimilarWords | null} */
export function similarWords(ranked, examples) {
  if (!ranked) return null;
  const { similarity, same_as } = ranked;
  /** @param {string} id */
  const name = (id) => nameOf(examples.find((example) => example.id === id));
  if (same_as !== null) return { label: "The same vacancy", isStrong: false, text: ` as ${name(same_as)}, which is in the group.` };
  if (!similarity) return null;
  const { band, example, shared_skills, title } = similarity;
  if (band === "unknown") return { label: "Too little text to compare", isStrong: false, text: " with the vacancies of the group." };
  if (band === "little") return { label: "Little in common", isStrong: false, text: ` with the vacancies of the group${title === "other" ? ": another kind of work" : ""}.` };
  const isStrong = band === "very_similar";
  const shared = shared_skills?.slice(0, SHOWN_SKILLS).join(", ");
  return { label: isStrong ? "Very similar" : "Similar", isStrong, text: ` to ${name(example)}${shared ? `: ${shared}` : ""}` };
}

const TITLES = /** @type {const} */ ({ same: "the same kind of title", same_field: "a title of the same field", close: "a title of a neighbouring field", other: "a title of another profession", unknown: null });
const LEVELS = /** @type {const} */ ({ same: "the same level", near: null, different: "another level", unknown: null });
const FORMATS = /** @type {const} */ ({ same: "the same work format", different: "another work format", unknown: null });

/** What an opened vacancy says besides its row: the facts, and the closest vacancy where the row does not name it. @param {RankedView | undefined} ranked @param {ComparedExample[]} examples @returns {string | null} */
export function closestText(ranked, examples) {
  if (!ranked?.similarity) return null;
  const { band, example, shared_skills, title, seniority, work_format } = ranked.similarity;
  const isNamed = band === "very_similar" || band === "similar";
  const facts = [TITLES[title], LEVELS[seniority], FORMATS[work_format]].filter((fact) => fact !== null);
  const about = listed(facts);
  return [
    isNamed ? "" : `The closest one is ${nameOf(examples.find(({ id }) => id === example))}.`,
    isNamed ? "" : shared_skills ? `Both name ${listed(shared_skills)}.` : "They share no skill we know.",
    about && `${about.charAt(0).toUpperCase()}${about.slice(1)}.`,
  ].filter(Boolean).join(" ");
}

/**
 * Says that the vacancies filters come from are of different kinds; "" when they are not.
 * @param {ComparedExample[]} examples
 * @param {number} reads Only so many, the newest, are read.
 */
export function unlikeText(examples, reads) {
  const read = examples.slice(-reads);
  const unlike = read.filter(({ closest }) => closest?.band === "little");
  if (reads === 0 || unlike.length === 0) return "";
  if (unlike.length === read.length) return "These vacancies have little in common with each other, so filters for all of them are broad.";
  return `Little in common with the others: ${namesText(unlike.map(nameOf))}. Filters for all of them are broad.`;
}

/**
 * The window of Claude Code that proposes filters. hidden: nothing can be done here now.
 * @typedef {{ state: "hidden" | "idle" | "going" | "silent", status: string, note: string, button: string | null, canClose: boolean }} WindowWords
 */

/** @param {SimilarView} similar @param {string} unlike @param {Date} date @returns {WindowWords} */
export function windowWords({ examples, reads, started, now, touched_at, proposal }, unlike, date) {
  const going = { state: /** @type {const} */ ("going"), note: "Its proposal comes here, into the filters. Nothing is saved or searched by itself.", button: null, canClose: true };
  const isAnswered = started !== null && proposal !== null && proposal.proposed_at > started.since;
  const isWaiting = started !== null && !isAnswered;
  const isSilent = isSilentSince([isWaiting ? started.since : null, now > 0 ? touched_at : null], date);
  if ((isWaiting || now > 0) && !isSilent) return { ...going, status: isWaiting ? "Claude Code works in its own window." : `Claude Code is reading ${now === 1 ? "a vacancy" : `${now} vacancies`} of the group now.` };
  const canClose = now > 0;
  const silence = `No proposal for ${SILENT_MS / 60_000} minutes. Look at the window of Claude Code. `;
  // From the same vacancies the answer would be the same.
  if (examples === 0 || (proposal && !proposal.is_outdated)) return isSilent ? { state: "silent", status: silence.trim(), note: "", button: null, canClose } : { state: "hidden", status: "", note: "", button: null, canClose };
  const button = `Find similar to ${examples === 1 ? "this vacancy" : "these vacancies"}`;
  const what = examples === 1 ? "the vacancy" : examples > reads ? `the newest ${reads} of the ${examples} vacancies` : `the ${examples} vacancies`;
  const note = [
    `Claude Code reads ${what} of the group and proposes filters. It opens in its own window and uses your Claude subscription.`,
    "3 to 5 similar ones work best.",
    unlike,
  ].filter(Boolean).join(" ");
  if (isSilent) return { state: "silent", status: `${silence}If it is closed, start again.`, note, button, canClose };
  return { state: "idle", status: "", note, button, canClose };
}

/**
 * The form with a proposal. What is not proposed stays as it was saved, also a filter the proposal leaves open: to clear
 * it would make the next search wider without a word.
 * @param {SearchFilters | null} saved @param {FilterProposal["filters"]} proposed @returns {FormValues}
 */
export const proposedForm = (saved, proposed) => formOf(/** @type {SearchFilters} */ ({ ...saved, ...Object.fromEntries(Object.entries(proposed).filter(([, value]) => value !== null)) }));

/** @typedef {{ tone: "" | "warn", text: string }} Line */

/** What stands above the fields of a proposal. @param {ProposalView} proposal @param {boolean} hasFilters @param {string} unlike @returns {Line[]} */
export function proposalLines({ summary, examples, titles_not_met, is_outdated }, hasFilters, unlike) {
  const names = examples.flatMap(({ name }) => (name ? [short(name)] : []));
  const lost = examples.length - names.length;
  const from = [...names, ...(lost > 0 ? [lost === 1 ? "one more vacancy" : `${lost} more vacancies`] : [])];
  /** @type {Line[]} */
  const lines = [
    ...(is_outdated ? [{ tone: /** @type {const} */ ("warn"), text: "The vacancies of the group have changed since. You can still use this proposal, or ask for a new one." }] : []),
    { tone: "", text: summary },
    { tone: "", text: `Made from: ${namesText(from)}.` },
    ...(titles_not_met ?? []).map(({ name, reason }) => ({ tone: /** @type {const} */ (""), text: `The titles do not find ${name ? short(name) : NAMELESS}: ${reason}` })),
    // It is about the vacancies of now.
    ...(unlike && !is_outdated ? [{ tone: /** @type {const} */ ("warn"), text: unlike }] : []),
    { tone: "", text: `Change what you like. ${hasFilters ? "Your saved filters stay until you save these." : "You set the days and the number of vacancies yourself."}` },
  ];
  return lines;
}

/** The fields of the form and the filters a proposal has for them. */
export const PROPOSED_FIELDS = /** @type {const} */ ({ titles: "titles_include", withoutTitles: "titles_exclude", countries: "countries", formats: "work_formats", size: "company_size", years: "years_of_experience", languages: "languages" });

/**
 * Why a field has its value or stays open, what it does to the saved filter, and the places in the texts it was read
 * from; null when there is nothing to say.
 * @param {ProposalView} proposal @param {keyof typeof PROPOSED_FIELDS} field @param {SearchFilters | null} saved @param {Named[]} countries
 * @returns {{ lines: { label: string, text: string }[], quotes: { quote: string, name: string }[] } | null}
 */
export function reasonOf({ filters, reasons, read }, field, saved, countries) {
  const filter = PROPOSED_FIELDS[field];
  const reason = reasons[filter];
  const before = saved?.[filter] == null ? "" : filterText(saved, filter, countries);
  /** @type {{ label: string, text: string }[]} */
  const lines = [];
  if (filters[filter] !== null) {
    lines.push({ label: "Why:", text: reason ?? "" });
    const isSame = JSON.stringify(sorted(saved?.[filter])) === JSON.stringify(sorted(filters[filter]));
    if (before && !isSame) lines.push({ label: "Your saved filter was:", text: before });
  } else if (before) lines.push({ label: "Kept from your saved filters:", text: `The proposal leaves this open.${reason ? ` ${reason}` : ""}` });
  else if (reason) lines.push({ label: "Left open:", text: reason });
  if (lines.length === 0) return null;
  const quotes = (read ?? []).filter((entry) => entry.filter === filter).map(({ quote, name }) => ({ quote, name: name ? short(name) : NAMELESS }));
  return { lines, quotes };
}

/** @param {unknown} value A list, whose order says nothing, or a range. */
const sorted = (value) => (Array.isArray(value) ? value.toSorted() : value);
