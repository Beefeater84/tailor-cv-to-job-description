// The filters of a search that a source leaves to code.
import { companyKey, languageKey, words } from "../contract/index.ts";
import type { FilterName, PostingLocation, Range, SearchFilters } from "../contract/index.ts";
import { countriesIn } from "./countries.ts";
import { COUNTRY_CODES } from "./country-data.ts";
import type { CollectedPosting } from "./source.ts";
import { titleWordsOf } from "./spelling.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

const CODES = new Set(COUNTRY_CODES);

/** Whether the title has all words of the term next to each other. A term without words is in no title. */
function hasTerm(title: string[], term: string[]): boolean {
  return term.length > 0 && title.some((_, start) => term.every((word, i) => title[start + i] === word));
}

/** Whether a title has any of the terms, by whole words, in any case and whatever stands between them. "Full Stack" is "Fullstack" too. */
export function titleMatcher(terms: string[]): (title: string) => boolean {
  const termWords = terms.map((term) => {
    const joined = titleWordsOf(term);
    // "Back End" is not looked for in two words: they can belong to two parts of a title.
    return { joined, isWritten: joined.length === words(term).length };
  });
  return (title) => {
    // As it is written too: "Ops" and "Stack Engineer" are in "Dev Ops Engineer" and "Full Stack Engineer".
    const [joined, written] = [titleWordsOf(title), words(title)];
    return termWords.some(({ joined: term, isWritten }) => hasTerm(joined, term) || (isWritten && hasTerm(written, term)));
  };
}

function overlaps(a: Range, b: Range): boolean {
  return (a.min ?? 0) <= (b.max ?? Infinity) && (b.min ?? 0) <= (a.max ?? Infinity);
}

/** The countries a location may be in, or null when that is not known. */
export function locationCountries({ text, country }: PostingLocation): ReadonlySet<string> | null {
  // In a text "DE" is also Delaware; as the country of a location it is not.
  if (country !== null && CODES.has(country)) return new Set([country]);
  return (country === null ? null : countriesIn(country)) ?? countriesIn(text);
}

type Test = (posting: CollectedPosting) => boolean;

/** For each filter, whether a posting passes. A value that is not known passes. */
function tests(filters: SearchFilters, now: Date): Record<Exclude<FilterName, "limit">, Test> {
  const { countries, work_formats, company_size, years_of_experience, languages, posted_within_days } = filters;
  const included = titleMatcher(filters.titles_include);
  const excluded = titleMatcher(filters.titles_exclude ?? []);
  const spoken = languages?.map(languageKey);
  const companies = new Set(filters.companies_exclude?.map(companyKey));
  const firstDay = posted_within_days === null ? "" : new Date(Math.max(0, now.getTime() - posted_within_days * DAY_MS)).toISOString().slice(0, 10);
  return {
    titles_include: ({ title }) => included(title),
    titles_exclude: ({ title }) => !excluded(title),
    // One place that is wanted or not known is enough.
    countries: ({ locations }) =>
      !countries ||
      !locations?.length ||
      locations.some((location) => {
        const possible = locationCountries(location);
        return possible === null || countries.some((country) => possible.has(country));
      }),
    work_formats: ({ work_format }) => !work_formats || work_format === null || work_formats.includes(work_format),
    company_size: ({ company }) => !company_size || !company.size || overlaps(company.size, company_size),
    years_of_experience: (posting) => !years_of_experience || !posting.years_of_experience || overlaps(posting.years_of_experience, years_of_experience),
    languages: ({ language }) => !spoken || language === null || spoken.includes(languageKey(language)),
    // Days as text; the first day counts, because the time of the publication is not known.
    posted_within_days: ({ published_on }) => published_on === null || published_on >= firstDay,
    companies_exclude: ({ company }) => !companies.has(companyKey(company.name)),
    exclude_agencies: ({ company }) => !filters.exclude_agencies || company.is_agency !== true,
  };
}

/**
 * Applies the named filters. Gives the filter that drops the posting, or null when it passes. The limit is not applied
 * here: it counts vacancies, and only the intake knows which vacancy a posting belongs to.
 */
export function postingFilter(filters: SearchFilters, names: readonly FilterName[], now: Date): (posting: CollectedPosting) => FilterName | null {
  const all = tests(filters, now);
  const active = names.flatMap((name) => (name === "limit" ? [] : [[name, all[name]] as const]));
  return (posting) => active.find(([, passes]) => !passes(posting))?.[0] ?? null;
}
