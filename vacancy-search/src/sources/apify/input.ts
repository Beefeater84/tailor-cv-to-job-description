// The filters of a search as the input of the actor `fantastic-jobs/advanced-linkedin-job-search-api`.
import { languageKey, words } from "../../contract/index.ts";
import type { FilterName, FilterUse, Range, SearchFilters, WorkFormat } from "../../contract/index.ts";
import { titleSpellings } from "../../collect/index.ts";
import type { SearchRequest } from "../../collect/index.ts";
import type { JsonObject } from "../json.ts";
import { countrySearchNames, languageName } from "./names.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The actor accepts this many results. */
const FEWEST_RESULTS = 10;
const MOST_RESULTS = 5000;

/** Its names of the work formats. "Remote OK": there is an office, and nobody has to come. */
export const ARRANGEMENTS: Record<WorkFormat, string[]> = {
  on_site: ["On-site"],
  hybrid: ["Hybrid"],
  remote: ["Remote OK", "Remote Solely"],
};

/** Its levels of experience, in years. */
export const EXPERIENCE: Record<string, Range> = {
  "0-2": { min: 0, max: 2 },
  "2-5": { min: 2, max: 5 },
  "5-10": { min: 5, max: 10 },
  "10+": { min: 10, max: null },
};

/** Filters the source applies in the same way as code would. The others it applies roughly, and code checks them again. */
const EXACT: readonly FilterName[] = ["work_formats", "exclude_agencies"];

export interface ActorInput {
  input: JsonObject;
  /** The most results the run can return. */
  results: number;
  filterUse: FilterUse;
}

/** The days to ask for. Days are compared as text; an hour of a posting is not known everywhere. */
function period(days: number | null, since: string | null, now: Date): JsonObject {
  const starts = [days === null ? null : now.getTime() - days * DAY_MS, since === null ? null : Date.parse(since)].filter((time) => time !== null);
  if (starts.length === 0) return { timeRange: "6m" };
  // The day before, because "after" a day may leave that day out.
  const after = new Date(Math.max(0, Math.max(...starts) - DAY_MS)).toISOString().slice(0, 10);
  return { timeRange: now.getTime() - Date.parse(after) <= 7 * DAY_MS ? "7d" : "6m", datePostedAfter: after };
}

/** The levels a range touches; null when it touches all, because the filter would then only drop unknown levels. */
function experienceLevels({ min, max }: Range): string[] | null {
  const all = Object.entries(EXPERIENCE);
  const touched = all.filter(([, level]) => (level.min ?? 0) <= (max ?? Infinity) && (level.max ?? Infinity) >= (min ?? 0));
  return touched.length < all.length ? touched.map(([name]) => name) : null;
}

/** The names of all values, or null when one has none: a filter without it would lose postings. */
function allNames(codes: string[] | null, nameOf: (code: string) => string[] | null): string[] | null {
  const names = codes?.map(nameOf) ?? [null];
  return names.includes(null) ? null : names.flatMap((name) => name ?? []);
}

export function actorInput({ filters, since }: SearchRequest, now: Date): ActorInput {
  const titles = filters.titles_include.filter((title) => words(title).length > 0);
  // Without a title the actor would return, and charge for, any job.
  if (titles.length === 0) throw new Error("The titles to search for have no letters or digits");
  const results = Math.min(MOST_RESULTS, Math.max(FEWEST_RESULTS, filters.limit));
  const { titles_exclude, countries, work_formats, company_size, years_of_experience, languages, companies_exclude } = filters;
  const wanted: Record<string, unknown> = {
    ...period(filters.posted_within_days, since, now),
    limit: results,
    descriptionType: "html",
    // Each title as code matches it: "Full Stack" is "Fullstack" too. More titles do not raise the price, results do.
    titleSearch: titles.flatMap(titleSpellings),
    titleExclusionSearch: titles_exclude?.flatMap(titleSpellings),
    locationSearch: allNames(countries, countrySearchNames),
    aiWorkArrangementFilter: work_formats?.flatMap((format) => ARRANGEMENTS[format]),
    organizationEmployeesGte: company_size?.min,
    organizationEmployeesLte: company_size?.max,
    aiExperienceLevelFilter: years_of_experience && experienceLevels(years_of_experience),
    aiLanguageFilter: allNames(languages, (code) => {
      const name = languageName(languageKey(code));
      return name === null ? null : [name];
    }),
    organizationExclusionSearch: companies_exclude,
    removeAgency: filters.exclude_agencies,
  };
  const set = (Object.keys(filters) as (keyof SearchFilters)[]).filter((name) => name !== "schema_version" && filters[name] !== null) as FilterName[];
  const isExact = (name: FilterName): boolean => EXACT.includes(name) || (name === "limit" && results <= filters.limit);
  const orNull = (names: FilterName[]): FilterName[] | null => (names.length > 0 ? names : null);
  return {
    input: Object.fromEntries(Object.entries(wanted).filter(([, value]) => value !== null && value !== undefined)),
    results,
    filterUse: { by_source: orNull(set.filter(isExact)), by_code: orNull(set.filter((name) => !isExact(name))), not_applied: null },
  };
}
