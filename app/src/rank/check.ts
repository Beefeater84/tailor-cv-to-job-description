// What code checks in the answer of the model: quotes against the vacancy, references and restrictions against the profile.
// It cannot tell whether a judgement is right, only that something stands behind it that could show it.
import { hasQuote, hasTerm, normalizeSpace } from "../../../tailor-cv/src/contract/index.ts";
import type { Assessment, AssessedRestriction } from "../../../vacancy-search/src/contract/index.ts";
import { briefRefs } from "./candidate.ts";
import type { CandidateBrief } from "./candidate.ts";

export type Judgement = Pick<Assessment, "fit" | "reason" | "covered" | "missing" | "restrictions"> & { vacancy: string };

/** The texts of a vacancy that can be quoted, each on its own. */
export interface GivenVacancy {
  vacancy: string;
  /** The title, the places and the text. */
  quotable: string[];
}

/** The profile has no field for a right to work or a nationality, so an answer about one is a guess, whatever kind the model calls it. */
const RIGHT_TO_WORK =
  /\b(?:work|working|entry|residence|employment|valid|EU|US) visas?\b|\bvisas? (?:sponsor\w*|support|status|holders?|required)\b|\bsponsor\w* (?:for |of |a |an |your |work |employment )*visas?\b|\b(?:work|residence) permits?\b|\bpermits? to work\b|\bright to work\b|\bwork authori[sz]ation\b|\b(?:authori[sz]ed|eligible|allowed|permitted|eligibility) to work\b|\bcitizenship\b|\bnationalit(?:y|ies)\b|\bArbeitserlaubnis\b|\bAufenthaltstitel\b/i;
/** Only in a restriction: as a requirement these can be the work itself, with citizens, export rules, cards or events. */
const PERMIT_WORDS = /\bvisas?\b|\bsponsorship\b|\bcitizens?\b|\bnationals\b|\bU\.?S\.? persons?\b|\bexport[- ](?:control|licen[cs]e|administration)|\bITAR\b|\bprotected individuals?\b/i;

const LANGUAGE = /\b(?:English|German|French|Spanish|Italian|Portuguese|Dutch|Polish|Czech|Slovak|Swedish|Danish|Norwegian|Finnish|Greek|Turkish|Russian|Ukrainian|Romanian|Hungarian|Bulgarian|Croatian|Serbian|Hebrew|Arabic|Hindi|Chinese|Mandarin|Japanese|Korean)\b/i;
const LEVEL = /\b(?:fluen\w*|native|proficien\w*|conversational|spoken|written|speak\w*|language|[ABC][12])\b/i;

const WORK_FORMAT = /\bon-?site\b|\boffices?\b|\bin[- ]person\b|\bremote(?:ly)?\b|\bhybrid\b|\bfrom home\b/i;
const WORKING_HOURS = /\btime ?zones?\b|\bhours\b|\boverlap\b|\bC?E[ES]?T\b|\bGMT\b|\bUTC\b/i;
const EDUCATION = /\bdegrees?\b|\bdiploma\b|\bbachelor\b|\bmasters?\b|\bph\.?d\b|\bcertifi\w+|\bqualification/i;

/** What in the profile could answer a condition of the kind "other". It has fields for a few of them only. */
function wrongOther(condition: string, refs: string[], { search }: CandidateBrief): string | null {
  if (WORK_FORMAT.test(condition)) {
    if (!refs.includes("search")) return 'only "search" says which work formats the candidate wants: name it, or answer unknown';
    return search.work_formats ? null : "the profile names no work formats, so it is unknown";
  }
  if (WORKING_HOURS.test(condition)) {
    if (!refs.includes("search")) return 'only "search" says where and in which time zone the candidate is: name it, or answer unknown';
    return search.time_zone ?? search.current_city ? null : "the profile names no time zone and no city, so it is unknown";
  }
  if (EDUCATION.test(condition)) return refs.some((ref) => ref.startsWith("education/")) ? null : 'only a unit "education/…" shows it: name it, or answer unknown';
  return "the profile has no place for this condition, so it is unknown";
}

const mainName = (name: string): string => name.split(/[(,/]/)[0]!.trim().toLowerCase();
const namesLanguage = (text: string, languages: { name: string }[]): boolean => languages.some(({ name }) => text.toLowerCase().includes(mainName(name)));

function wrongAnswer({ kind, text, quote, profile_refs }: AssessedRestriction, brief: CandidateBrief): string | null {
  const refs = profile_refs!;
  if (kind === "right_to_work" || [RIGHT_TO_WORK, PERMIT_WORDS].some((words) => words.test(`${text} ${quote}`))) return "the profile does not say whether the candidate may work in a country or what their nationality is, so it is unknown. Give another condition of the same sentence as a restriction of its own, with a shorter quote";
  if (kind !== "language" && LANGUAGE.test(text) && LEVEL.test(text)) return 'it is a restriction of the kind "language"';
  if (kind === "country" || kind === "relocation") {
    if (!refs.includes("search")) return 'only the unit "search" says where the candidate wants to work: name it, or answer unknown';
    const { apply_locations, relocation, region, current_city } = brief.search;
    return apply_locations ?? relocation ?? region ?? current_city ? null : "the profile names no places, so it is unknown";
  }
  if (kind === "language") {
    const named = (brief.languages ?? []).filter(({ ref }) => refs.includes(ref));
    if (named.length === 0) return 'only a unit "languages/<n>" says what the candidate speaks: name it, or answer unknown';
    return namesLanguage(text, named) ? null : `the unit named is ${named.map(({ name }) => name).join(", ")}, and "text" does not name this language: a language the profile does not have is unknown`;
  }
  return wrongOther(text, refs, brief);
}

/** What cannot show that a requirement is met. */
function wrongProof(requirement: string, refs: string[], { languages }: CandidateBrief): string | null {
  const empty = refs.filter((ref) => ref === "person" || ref === "search");
  if (empty.length > 0) return `${empty.map((ref) => `"${ref}"`).join(" and ")} shows no work: name the job, the project, the achievement or the skill that does`;
  if (!refs.every((ref) => ref.startsWith("languages/"))) return null;
  return namesLanguage(requirement, (languages ?? []).filter(({ ref }) => refs.includes(ref))) ? null : "a language shows only itself: name the work that shows the requirement";
}

/** A letter or digit of a script that puts spaces between words. */
const LETTER = /(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}]/u;
/** With fewer letters and digits a quote can stand anywhere, such as "in" or "the". */
const ENOUGH_LETTERS = 5;

function isWholeWords(text: string, quote: string): boolean {
  const [all, part] = [normalizeSpace(text), normalizeSpace(quote)];
  const isCut = (inside: string, outside: string): boolean => LETTER.test(inside) && LETTER.test(outside);
  for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) {
    if (!isCut(part[0]!, all[at - 1] ?? "") && !isCut(part.at(-1)!, all[at + part.length] ?? "")) return true;
  }
  return false;
}

/** `label`: the requirement or the condition the quote is for. */
function wrongQuote(quote: string, label: string, { vacancy, quotable }: GivenVacancy): string | null {
  const texts = quotable.filter((text) => hasQuote(text, quote));
  if (texts.length === 0) return `is not word for word in the title, a place or the text of ${vacancy}`;
  if (!texts.some((text) => isWholeWords(text, quote))) return "is cut in the middle of a word: quote whole words";
  const isWhole = texts.some((text) => normalizeSpace(text) === normalizeSpace(quote));
  const letters = [...quote].filter((sign) => LETTER.test(sign)).length;
  const hasOtherScript = [...quote].some((sign) => /\p{L}/u.test(sign) && !LETTER.test(sign));
  return isWhole || hasOtherScript || letters >= ENOUGH_LETTERS || hasTerm(label, quote) ? null : `is too short to show "${label}": quote the passage that says it`;
}

/** Every violation, so that the model can fix all of them at once. */
export function checkJudgements(judgements: Judgement[], given: GivenVacancy[], brief: CandidateBrief): string[] {
  const refs = briefRefs(brief);
  const violations: string[] = [];
  judgements.forEach((judgement, i) => {
    const at = `/output/assessments/${i}`;
    const vacancy = given.find((entry) => entry.vacancy === judgement.vacancy);
    if (!vacancy) {
      violations.push(`${at}/vacancy: there is no "${judgement.vacancy}" in this step`);
      return;
    }
    if (judgements.findIndex((other) => other.vacancy === judgement.vacancy) < i) violations.push(`${at}/vacancy: "${judgement.vacancy}" is answered twice`);
    const checkQuote = (quote: string, label: string, path: string): void => {
      const wrong = wrongQuote(quote, label, vacancy);
      if (wrong) violations.push(`${at}${path}/quote: ${wrong}`);
    };
    /** Whether all are there. */
    const checkRefs = (named: string[], path: string): boolean => {
      const unknown = named.filter((ref) => !refs.has(ref));
      for (const ref of unknown) violations.push(`${at}${path}/profile_refs: candidate.json has no unit "${ref}"`);
      return unknown.length === 0;
    };
    const { fit, covered, missing, restrictions } = judgement;
    covered?.forEach(({ requirement, quote, profile_refs }, n) => {
      const path = `/covered/${n}`;
      checkQuote(quote, requirement, path);
      const areKnown = checkRefs(profile_refs, path);
      if (RIGHT_TO_WORK.test(requirement)) {
        violations.push(`${at}${path}: the profile does not say whether the candidate may work in a country. When this is a condition for the candidate, make it a restriction with stops "unknown". If it is a task of the job, name the task in other words`);
        return;
      }
      const wrong = areKnown ? wrongProof(requirement, profile_refs, brief) : null;
      if (wrong) violations.push(`${at}${path}/profile_refs: ${wrong}`);
    });
    missing?.forEach(({ requirement, quote }, n) => checkQuote(quote, requirement, `/missing/${n}`));
    restrictions?.forEach((restriction, n) => {
      const path = `/restrictions/${n}`;
      checkQuote(restriction.quote, restriction.text, path);
      const { stops, profile_refs } = restriction;
      if (stops === "unknown") {
        if (profile_refs !== null) violations.push(`${at}${path}/profile_refs: must be null when stops is "unknown"`);
      } else if (profile_refs === null) {
        violations.push(`${at}${path}/profile_refs: stops "${stops}" needs what in the profile says so. When nothing does, it is "unknown"`);
      } else {
        const wrong = checkRefs(profile_refs, path) ? wrongAnswer(restriction, brief) : null;
        if (wrong) violations.push(`${at}${path}/stops: ${wrong}`);
      }
    });
    const isStopped = restrictions?.some(({ stops }) => stops === "yes") ?? false;
    if (fit !== "poor" && isStopped) violations.push(`${at}/fit: is "${fit}", and a restriction stops the candidate: one of the two is wrong`);
    if (fit === "good" && covered === null) violations.push(`${at}/fit: is "good", and no requirement is covered`);
    if (fit === "poor" && missing === null && !isStopped) violations.push(`${at}/fit: is "poor", and nothing says why: name what is missing, or the restriction that stops the candidate`);
  });
  for (const { vacancy } of given) if (!judgements.some((judgement) => judgement.vacancy === vacancy)) violations.push(`/output/assessments: "${vacancy}" is not answered`);
  return violations;
}
