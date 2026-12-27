// The example vacancies of the look-alike search: they are the vacancies of the group. `vacancy.json` has the text; the
// country, the format and the like are known only when the vacancy was taken from the found list.
import { hashOf, readVacancy } from "../../../tailor-cv/src/storage/index.ts";
import { locationCountries, placesIn } from "../../../vacancy-search/src/collect/index.ts";
import type { FoundVacancy, PostingLocation, Range, WorkFormat } from "../../../vacancy-search/src/contract/index.ts";
import type { ExampleVacancy } from "../../../vacancy-search/src/rank/index.ts";
import { listMarks, openGroup } from "../../../vacancy-search/src/run/index.ts";
import { getFoundVacancy } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { betterLanguage } from "./language.ts";

/** Filters are proposed from the newest ones only. */
export const MOST_EXAMPLES = 5;

/** What a source says about the vacancy, or code can tell for sure; null when it is not known. */
export interface ExampleFacts {
  /** Codes. */
  countries: string[] | null;
  work_format: WorkFormat | null;
  company_size: Range | null;
  years_of_experience: Range | null;
  language: string | null;
}

export interface Example extends ExampleVacancy {
  places: string[];
  facts: ExampleFacts;
  /** As the source says it. `facts` has the one that code reads in the text when the two differ. */
  source_language: string | null;
}

export interface GroupExamples {
  /** All that can be read, in the order in which they came into the group. */
  examples: Example[];
  /** Vacancies of the group that cannot be read. */
  unreadable: string[];
}

const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);

/** More countries than this are a region such as "Europe": that is no choice of countries. */
const FEW_COUNTRIES = 5;

/** The countries a text names, without regions of many countries. */
export function namedCountries(text: string): string[] {
  const places = placesIn(text);
  return places && (!places.hasRegion || places.countries.size <= FEW_COUNTRIES) ? [...places.countries] : [];
}

/** Whether a place leaves the country open: "Worldwide", or a region of many countries. */
export function isWide(place: string): boolean {
  const places = placesIn(place);
  return places ? places.hasRegion && places.countries.size > FEW_COUNTRIES : /\b(?:worldwide|anywhere|global(?:ly)?)\b/i.test(place);
}

function countriesOf(location: PostingLocation): string[] {
  const countries = locationCountries({ ...location, text: "" });
  return countries && countries.size <= FEW_COUNTRIES ? [...countries] : namedCountries(location.text);
}

function readExample(root: string, id: string, found: FoundVacancy | null): Example | null {
  const vacancy = readVacancy(root, id);
  if (!vacancy) return null;
  const { title, company, description, tags } = vacancy;
  const locations = found?.postings.flatMap(({ locations }) => locations ?? []) ?? [];
  return {
    id,
    title: title ?? found?.title ?? "",
    company: company ?? found?.company.name ?? "",
    description,
    skills: tags,
    work_format: found?.work_format ?? null,
    seniority: found?.seniority ?? null,
    places: [...new Set(locations.map(({ text }) => text.replace(/\s+/g, " ").trim()))].filter(Boolean).sort(),
    facts: {
      countries: orNull([...new Set(locations.flatMap(countriesOf))].sort()),
      work_format: found?.work_format ?? null,
      company_size: found?.company.size ?? null,
      years_of_experience: found?.years_of_experience ?? null,
      language: betterLanguage(description, found?.language ?? null),
    },
    source_language: found?.language ?? null,
  };
}

export function readExamples(store: Store, root: string, groupId: string): GroupExamples {
  const { vacancyIds } = openGroup(store, root, groupId);
  const foundIds = new Map(listMarks(store, root, groupId).flatMap(({ vacancy_id, found_vacancy_id }) => (vacancy_id === null ? [] : [[vacancy_id, found_vacancy_id] as const])));
  const examples: Example[] = [];
  const unreadable: string[] = [];
  for (const id of vacancyIds) {
    const foundId = foundIds.get(id);
    let example: Example | null = null;
    try {
      example = readExample(root, id, foundId === undefined ? null : getFoundVacancy(store, foundId));
    } catch {
      // A broken file of one vacancy must not hide the others.
    }
    if (example) examples.push(example);
    else unreadable.push(id);
  }
  return { examples, unreadable };
}

/** The ones that filters are proposed from. */
export const newest = (examples: Example[]): Example[] => examples.slice(-MOST_EXAMPLES);

/** Of everything a model is given about it. */
export const exampleHash = ({ title, company, description, places, facts, seniority }: Example): string => hashOf({ title, company, description, places, facts, seniority });

/** The same as long as the examples and what is known about them are: for noticing that a comparison with them has to be made again. */
export const examplesVersion = (examples: Example[]): string => hashOf(examples.map((example) => [example.id, exampleHash(example), example.skills]));
