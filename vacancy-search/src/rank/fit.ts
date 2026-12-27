// The quick fit: how well a vacancy suits the candidate, by code alone, with the facts it rests on.
import { locationCountries, placesIn } from "../collect/index.ts";
import { languageKey } from "../contract/index.ts";
import type { CandidateSummary, FitBand, FoundVacancy, Range, WorkFormat } from "../contract/index.ts";
// Not from `sources/index.ts`: only the names of languages are needed, not the sources.
import { languageCode } from "../sources/apify/names.ts";
import { titleMatcherFor } from "./profession.ts";
import type { TitleMatch } from "./profession.ts";
import type { AskedSkill, NamedIn, OwnSkill } from "./skills.ts";
import type { Strength } from "./strength.ts";
import type { KnownSkill } from "./vocabulary.ts";

export interface FitSkill {
  name: string;
  /**
   * implied: it follows from a narrower skill of the profile. not_in_profile: the profile does not name it, and the
   * candidate may still have it.
   */
  state: OwnSkill["state"] | "not_in_profile";
  /** Only with the state implied: the skills of the profile it follows from, such as PostgreSQL for SQL. */
  through: string[] | null;
  named_in: NamedIn;
  /**
   * How strongly the text asks for it. mentioned: also when that is not sure. alternative: the profile lacks it, but has
   * another skill of which the text says that one is enough: "Python or TypeScript".
   */
  strength: Strength | "alternative";
  /** Asked for nearly everywhere, such as Git. When the profile does not name it, that lowers nothing. */
  is_general: boolean;
}

/** unknown: the vacancy or the profile does not say, or not clearly. It never lowers the fit. */
export type Suits = "yes" | "no" | "unknown";

/** `asked` is of the vacancy, `profile` of the candidate; null when there is no value. */
export interface QuickFit {
  band: FitBand;
  /** From 0 to 1, for the order only: the band decides first. */
  score: number;
  /** Too few skills are recognised, or the profile has none: the band is a guess in the middle. */
  is_uncertain: boolean;
  /** The part of the asked skills that the profile has, from 0 to 1; null when either has none. */
  skill_share: number | null;
  /** The most telling first. */
  covered: FitSkill[] | null;
  missing: FitSkill[] | null;
  title: { match: TitleMatch; asked: string; profile: string[] | null };
  /** `asked`: codes of the countries, only when the places name at most a few. */
  country: { suits: Suits; asked: string[] | null; profile: string[] | null };
  work_format: { suits: Suits; asked: WorkFormat | null; profile: WorkFormat[] | null };
  /** The language of the text. `profile` is the level; null with "no" means that the profile does not name the language. */
  language: { suits: Suits; asked: string | null; profile: string | null };
  /** `asks_less`: the most years it asks for are far below those of the profile. That still suits: the years are enough. */
  years: { suits: Suits; asks_less: boolean; asked: Range | null; profile: number | null };
  /** What made the band lower than the skills in common alone. */
  lowered_by: Lowering[] | null;
}

/**
 * title_skill: the profile names no skill of the title. must_have: it lacks a skill the text insists on; these are in
 * `missing` with that strength. less_experience: see `years.asks_less`.
 */
export type Lowering = "title" | "title_skill" | "must_have" | "country" | "work_format" | "language" | "years" | "less_experience";

const BANDS: readonly FitBand[] = ["poor", "possible", "good"];

/** What part of the asked skills makes a band. A vacancy lists more than one person has. */
const GOOD_SHARE = 0.5;
const POSSIBLE_SHARE = 0.25;
/** How many of the asked skills the profile has, by `skill_share`: before anything lowers the band. */
export const bandOfShare = (share: number): FitBand => (share >= GOOD_SHARE ? "good" : share >= POSSIBLE_SHARE ? "possible" : "poor");
/** With fewer recognised skills the share says nothing. */
const ENOUGH_SKILLS = 3;

const PLACE_WEIGHT: Record<NamedIn, number> = { title: 3, text: 1, tags: 0.5 };
/** In the text. A skill in the title keeps the weight of the title. */
const STRENGTH_WEIGHT: Record<FitSkill["strength"], number> = { must_have: 2, required: 1.25, mentioned: 1, nice_to_have: 0.5, alternative: 0.25 };
const GENERAL_WEIGHT = 0.3;
const TAGS_LIMIT = 0.5;
const STATE_WEIGHT = { backed: 1, named: 0.75, implied: 0.7, not_in_profile: 0 };
/** It follows from a skill that itself is only named. */
const IMPLIED_BY_NAMED = 0.5;

/** One year less is no obstacle, and the years of the profile are rounded down. */
const YEARS_SHORT = 2;

/** "Up to 2 years" is clearly meant for others than somebody with 15; "up to 5" need not be. */
const isFarBelow = (max: number, own: number): boolean => own - max >= 8 && own >= max * 4;

/** The share is pulled to the middle as if these were asked too: one skill of one is not better than nine of ten. */
const PRIOR = { covered: 1, asked: 2.5 };

const orNull = <T>(values: T[]): T[] | null => (values.length > 0 ? values : null);
const rounded = (value: number): number => Math.round(value * 1000) / 1000;

function weigh(asked: AskedSkill[], states: Map<KnownSkill, OwnSkill>): { skills: FitSkill[]; share: number; weight: number } {
  const weighed = asked.map(({ skill, named_in, strength: said, alternatives }) => {
    const own = states.get(skill);
    const state = own?.state ?? "not_in_profile";
    const strength = !own && alternatives.some((other) => states.has(other)) ? "alternative" : said;
    return {
      fit: { name: skill.name, state, through: own?.through ?? null, named_in, strength, is_general: skill.general } satisfies FitSkill,
      // A general one can only help: known in any way, it counts in full.
      value: skill.general && own ? 1 : own?.state === "implied" && !own.isBacked ? IMPLIED_BY_NAMED : STATE_WEIGHT[state],
      weight: !skill.general ? (named_in === "text" ? STRENGTH_WEIGHT[strength] : PLACE_WEIGHT[named_in]) : state === "not_in_profile" ? 0 : GENERAL_WEIGHT,
    };
  });
  const sum = (entries: typeof weighed): number => entries.reduce((total, { weight }) => total + weight, 0);
  const own = sum(weighed.filter(({ fit }) => fit.named_in !== "tags"));
  const tags = sum(weighed.filter(({ fit }) => fit.named_in === "tags"));
  // Some sources add thirty tags to a text with three skills. All tags together weigh at most half of the text.
  const factor = own > 0 && tags > own * TAGS_LIMIT ? (own * TAGS_LIMIT) / tags : 1;
  for (const entry of weighed) if (entry.fit.named_in === "tags") entry.weight *= factor;
  const weight = sum(weighed);
  const covered = weighed.reduce((total, entry) => total + entry.weight * entry.value, 0);
  return { skills: weighed.sort((a, b) => b.weight - a.weight).map(({ fit }) => fit), share: weight > 0 ? covered / weight : 0, weight };
}

/** The skills the text insists on and the profile lacks. Of alternatives only one is needed, so they count once. */
function missingMustHaves(asked: AskedSkill[], states: Map<KnownSkill, OwnSkill>): AskedSkill[] {
  const missing: AskedSkill[] = [];
  for (const entry of asked) {
    const { skill, strength, alternatives } = entry;
    if (strength !== "must_have" || skill.general || states.has(skill) || alternatives.some((other) => states.has(other))) continue;
    if (!missing.some((other) => alternatives.includes(other.skill))) missing.push(entry);
  }
  return missing;
}

/** Several skills the text insists on are missing, and more of them than the profile has. */
function lacksTheCore(asked: AskedSkill[], missing: AskedSkill[], states: Map<KnownSkill, OwnSkill>): boolean {
  return missing.length >= 2 && missing.length > asked.filter(({ skill, strength }) => strength === "must_have" && !skill.general && states.has(skill)).length;
}

interface WantedPlaces {
  countries: ReadonlySet<string>;
  /** Of these the profile does not say whether the candidate wants to work there. */
  home: ReadonlySet<string>;
  /** Whether a country that is not named is surely not wanted. */
  isComplete: boolean;
}

const NOWHERE: ReadonlySet<string> = new Set();

/** The texts are free: one that names no known place leaves every other country open. */
function wantedPlaces({ apply, current, relocation }: CandidateSummary["places"]): WantedPlaces {
  const home = (current === null ? null : placesIn(current)?.countries) ?? NOWHERE;
  const named = (apply ?? []).map((text) => placesIn(text)?.countries ?? null);
  const move = relocation === null ? NOWHERE : (placesIn(relocation)?.countries ?? null);
  return {
    countries: new Set([...named, move, apply === null ? home : null].flatMap((countries) => [...(countries ?? [])])),
    home,
    isComplete: apply !== null && move !== null && named.every((countries) => countries !== null),
  };
}

/** More codes than this are a region, and naming them all explains nothing. */
const FEW_COUNTRIES = 5;
const fewCodes = (codes: Iterable<string>): string[] | null => {
  const all = [...codes].sort();
  return all.length > FEW_COUNTRIES ? null : orNull(all);
};

function fitCountry({ postings }: FoundVacancy, wanted: WantedPlaces): QuickFit["country"] {
  const places = postings.flatMap(({ locations }) => (locations?.length ? locations.map(locationCountries) : [null]));
  const asked = new Set(places.flatMap((countries) => [...(countries ?? [])]));
  const has = (countries: ReadonlySet<string>): boolean => [...asked].some((code) => countries.has(code));
  // One place that suits is enough, and one that is not known can suit.
  const suits = has(wanted.countries) ? "yes" : !wanted.isComplete || places.includes(null) || has(wanted.home) ? "unknown" : "no";
  return { suits, asked: fewCodes(asked), profile: fewCodes(wanted.countries) };
}

function fitLanguage({ language }: FoundVacancy, levels: Map<string, string>, isReadable: boolean): QuickFit["language"] {
  if (language === null) return { suits: "unknown", asked: null, profile: null };
  const level = levels.get(languageKey(language)) ?? null;
  if (level !== null) return { suits: level === "A1" || level === "A2" ? "no" : "yes", asked: language, profile: level };
  // Most vacancies are in English: a profile that names other languages only has most likely left it out.
  return { suits: levels.size === 0 || !isReadable || language === "en" ? "unknown" : "no", asked: language, profile: null };
}

/** Reads the candidate once; the function it gives is then quick for each vacancy. `states`: the skills of the profile. */
export function fitTo(candidate: CandidateSummary, states: Map<KnownSkill, OwnSkill>): (vacancy: FoundVacancy, asked: AskedSkill[]) => QuickFit {
  const matchTitle = titleMatcherFor(candidate.target_roles);
  const places = wantedPlaces(candidate.places);
  const languages = (candidate.languages ?? []).map(({ name, level }) => ({ code: languageCode(name) ?? languageCode(name.split(/[(,/]/)[0]!), level }));
  const levels = new Map(languages.flatMap(({ code, level }) => (code === null ? [] : [[languageKey(code), level] as const])));
  const formats = candidate.work_formats;
  const own = candidate.years_of_experience;

  return (vacancy, asked) => {
    const { skills, share, weight } = weigh(asked, states);
    const isUncertain = asked.filter(({ skill }) => !skill.general).length < ENOUGH_SKILLS || states.size === 0;
    const covered = skills.filter(({ state }) => state !== "not_in_profile");
    const missing = skills.filter(({ state }) => state === "not_in_profile");

    const title = { match: matchTitle(vacancy.title), asked: vacancy.title, profile: candidate.target_roles };
    const country = fitCountry(vacancy, places);
    const format = vacancy.work_format;
    const work_format = { suits: format === null || formats === null ? "unknown" : formats.includes(format) ? "yes" : "no", asked: format, profile: formats } as const;
    const language = fitLanguage(vacancy, levels, languages.every(({ code }) => code !== null));
    const min = vacancy.years_of_experience?.min ?? null;
    const max = vacancy.years_of_experience?.max ?? null;
    const years = { suits: vacancy.years_of_experience === null || own === null ? "unknown" : min === null || min <= own ? "yes" : "no", asks_less: max !== null && own !== null && isFarBelow(max, own), asked: vacancy.years_of_experience, profile: own } as const;

    // "Java Developer" with a text about Docker, AWS and SQL is still about Java.
    const inTitle = asked.filter(({ skill, named_in }) => named_in === "title" && !skill.general);
    const lacksTitleSkill = states.size > 0 && inTitle.length > 0 && !inTitle.some(({ skill }) => states.has(skill));

    const mustHaves = states.size > 0 ? missingMustHaves(asked, states) : [];

    const lowered: Lowering[] = [
      ...(title.match === "other" || title.match === "close" ? ["title" as const] : []),
      ...(country.suits === "no" ? ["country" as const] : []),
      ...(work_format.suits === "no" ? ["work_format" as const] : []),
      ...(language.suits === "no" ? ["language" as const] : []),
      ...(own !== null && min !== null && min - own >= YEARS_SHORT ? ["years" as const] : []),
      ...(years.asks_less ? ["less_experience" as const] : []),
    ];
    let level = isUncertain ? 1 : BANDS.indexOf(bandOfShare(share));
    level -= lowered.length;
    if (lacksTitleSkill && level === 2) {
      level = 1;
      lowered.push("title_skill");
    }
    // One that is missing keeps the band at possible; when most of the core is missing, it falls one step more.
    // An uncertain fit stays a guess in the middle.
    if (mustHaves.length > 0 && !isUncertain) {
      const lower = Math.min(level, 1) - (lacksTheCore(asked, mustHaves, states) ? 1 : 0);
      if (lower < level) lowered.push("must_have");
      level = lower;
    }
    if (title.match === "other") level = 0;

    const pulled = states.size === 0 ? PRIOR.covered / PRIOR.asked : (share * weight + PRIOR.covered) / (weight + PRIOR.asked);
    const score = pulled + (title.match === "wanted" ? 0.15 : 0) - (title.match === "other" ? 0.4 : 0) - 0.1 * lowered.length - (lacksTitleSkill && !lowered.includes("title_skill") ? 0.1 : 0);
    return {
      band: BANDS[Math.max(0, level)]!,
      score: rounded(Math.min(1, Math.max(0, score))),
      is_uncertain: isUncertain,
      skill_share: states.size === 0 || weight === 0 ? null : rounded(share),
      covered: orNull(covered),
      missing: orNull(missing),
      title,
      country,
      work_format,
      language,
      years,
      lowered_by: orNull(lowered),
    };
  };
}

/** Sorts the better fit first. */
export const byFit = (a: QuickFit, b: QuickFit): number => BANDS.indexOf(b.band) - BANDS.indexOf(a.band) || b.score - a.score;
