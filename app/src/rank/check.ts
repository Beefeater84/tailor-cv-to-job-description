// What code checks in the answer of the model: quotes against the vacancy, references and restrictions against the profile.
import { hasQuote } from "../../../tailor-cv/src/contract/index.ts";
import type { Assessment, AssessedRestriction } from "../../../vacancy-search/src/contract/index.ts";
import { briefRefs } from "./candidate.ts";
import type { CandidateBrief } from "./candidate.ts";

export type Judgement = Pick<Assessment, "fit" | "reason" | "covered" | "missing" | "restrictions"> & { vacancy: string };

/** The texts of a vacancy that can be quoted, each on its own. */
export interface GivenVacancy {
  vacancy: string;
  quotable: string[];
}

/** The profile has no field for a right to work or a nationality, so an answer about one is a guess, whatever kind the model calls it. */
const RIGHT_TO_WORK = /\bvisas?\b|\b(?:work|residence) permits?\b|\bpermits? to work\b|\bright to work\b|\bwork authori[sz]ation\b|\b(?:authori[sz]ed|eligible|allowed|permitted|eligibility) to work\b|\bcitizenship\b|\bnationalit(?:y|ies)\b|\bsponsorship\b|\bArbeitserlaubnis\b|\bAufenthaltstitel\b/i;
/** Only in a restriction: as a requirement these can be work with citizens or with export rules. */
const NATIONALITY = /\bcitizens?\b|\bnationals\b|\bU\.?S\.? persons?\b|\bexport[- ](?:control|licen[cs]e|administration)|\bITAR\b|\bprotected individuals?\b/i;

function wrongAnswer({ kind, text, quote, profile_refs: refs }: AssessedRestriction, { search, languages }: CandidateBrief): string | null {
  if (kind === "right_to_work" || [RIGHT_TO_WORK, NATIONALITY].some((words) => words.test(`${text} ${quote}`))) return "the profile does not say whether the candidate may work in a country or what their nationality is, so it is unknown. Give another condition of the same sentence as a restriction of its own, with a shorter quote";
  if (kind === "country" || kind === "relocation") {
    if (!refs!.includes("search")) return 'only the unit "search" says where the candidate wants to work: name it, or answer unknown';
    const { apply_locations, relocation, region, current_city } = search;
    return apply_locations ?? relocation ?? region ?? current_city ? null : "the profile names no places, so it is unknown";
  }
  if (kind === "language") {
    const named = (languages ?? []).filter(({ ref }) => refs!.includes(ref));
    if (named.length === 0) return 'only a unit "languages/<n>" says what the candidate speaks: name it, or answer unknown';
    const isMeant = named.some(({ name }) => text.toLowerCase().includes(name.split(/[(,/]/)[0]!.trim().toLowerCase()));
    return isMeant ? null : `the unit named is ${named.map(({ name }) => name).join(", ")}, and "text" does not name this language: a language the profile does not have is unknown`;
  }
  return null;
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
    const checkQuote = (quote: string, path: string): void => {
      if (!vacancy.quotable.some((text) => hasQuote(text, quote))) violations.push(`${at}${path}/quote: is not word for word in the title, a place or the text of ${judgement.vacancy}`);
    };
    const checkRefs = (named: string[], path: string): void => {
      for (const ref of named) if (!refs.has(ref)) violations.push(`${at}${path}/profile_refs: candidate.json has no unit "${ref}"`);
    };
    const { fit, covered, missing, restrictions } = judgement;
    covered?.forEach(({ requirement, quote, profile_refs }, n) => {
      checkQuote(quote, `/covered/${n}`);
      checkRefs(profile_refs, `/covered/${n}`);
      if (RIGHT_TO_WORK.test(requirement)) violations.push(`${at}/covered/${n}: the profile does not say whether the candidate may work in a country: make it a restriction with stops "unknown"`);
    });
    missing?.forEach(({ quote }, n) => checkQuote(quote, `/missing/${n}`));
    restrictions?.forEach((restriction, n) => {
      const path = `/restrictions/${n}`;
      checkQuote(restriction.quote, path);
      const { stops, profile_refs } = restriction;
      if (stops === "unknown") {
        if (profile_refs !== null) violations.push(`${at}${path}/profile_refs: must be null when stops is "unknown"`);
      } else if (profile_refs === null) {
        violations.push(`${at}${path}/profile_refs: stops "${stops}" needs what in the profile says so. When nothing does, it is "unknown"`);
      } else {
        checkRefs(profile_refs, path);
        const wrong = profile_refs.every((ref) => refs.has(ref)) ? wrongAnswer(restriction, brief) : null;
        if (wrong) violations.push(`${at}${path}/stops: ${wrong}`);
      }
    });
    if (fit !== "poor" && restrictions?.some(({ stops }) => stops === "yes")) violations.push(`${at}/fit: is "${fit}", and a restriction stops the candidate: one of the two is wrong`);
    if (fit === "good" && covered === null) violations.push(`${at}/fit: is "good", and no requirement is covered`);
  });
  for (const { vacancy } of given) if (!judgements.some((judgement) => judgement.vacancy === vacancy)) violations.push(`/output/assessments: "${vacancy}" is not answered`);
  return violations;
}
