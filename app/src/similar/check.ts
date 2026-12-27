// What code checks in the filters that a model proposes: every value comes from an example, and the examples themselves
// would be found. It cannot tell whether the titles are good ones.
import { titleMatcher } from "../../../vacancy-search/src/collect/index.ts";
import { languageKey, words } from "../../../vacancy-search/src/contract/index.ts";
import type { FilterProposal, ProposedFilters, Range, WorkFormat } from "../../../vacancy-search/src/contract/index.ts";
import { isBroadTitle } from "../../../vacancy-search/src/rank/index.ts";
import { wrongQuote } from "../steps/text.ts";
import type { Quotable } from "../steps/text.ts";
import { isWide, namedCountries } from "./examples.ts";
import type { ExampleFacts } from "./examples.ts";

interface Proposed<T> {
  value: T;
  reason: string;
}

type ReadFilter = NonNullable<FilterProposal["read"]>[number]["filter"];

/** What the model answers. */
export interface ProposalAnswer {
  filters: { titles_include: Proposed<string[]> } & { [Name in Exclude<keyof ProposedFilters, "titles_include">]: { value: ProposedFilters[Name]; reason: string | null } };
  summary: string;
  titles_not_met: { example: string; reason: string }[] | null;
  read: { example: string; filter: ReadFilter; quote: string }[] | null;
}

export interface GivenExample extends Quotable {
  title: string;
  places: string[];
  facts: ExampleFacts;
}

const FORMAT_WORDS: [WorkFormat, RegExp][] = [
  ["remote", /\bremote(?:ly)?\b|\bhome[- ]?office\b|\bfrom (?:home|anywhere)\b|\bdistributed\b|\bteletrabajo\b|t[ée]l[ée]travail|\bremot[oa]\b|\bzdaln/i],
  ["hybrid", /h[iyí]bri[dt]|\b(?:days?|tage?|d[ií]as?|jours?|times?|weeks?)\b.*\b(?:offices?|b[üu]ro|oficina|bureau|on-?site|home)\b|\b(?:offices?|b[üu]ro|oficina|bureau|on-?site)\b.*\b(?:days?|tage?|d[ií]as?|jours?|times?|weeks?)\b/i],
  ["on_site", /\bon[- ]?site\b|\bin[- ]person\b|\b(?:in|at|from) (?:the |our )?(?:\p{L}+ )?offices?\b|\boffice[- ](?:based|only|first)\b|\bvor ort\b|\bpresencial\b|\bsur site\b|\bin sede\b/iu],
];
const YEARS = /\b(?:years?|yrs?|jahr(?:en?)?|a[nñ]os?|ans|ann[ée]es?|anni|anos|jaar|jaren|lat|lata)\b/i;
const PEOPLE = /employ|\bpeople\b|\bpersons?\b|\bteam\b|\bstaff\b|colleague|mitarbeit|besch[äa]ftigt|\bpersonas\b|emplead|collabora|colabora|salari[ée]|\bmembers?\b|\bstrong\b|medewerker|pracownik|dipendent|\bheadcount\b|\bof us\b/i;

const NUMBER_WORDS = "one two three four five six seven eight nine ten eleven twelve".split(" ");

/** "1,000+", "10k", "3-5", "five". */
function numbersIn(text: string): number[] {
  const digits = [...text.matchAll(/(\d{1,3}(?:[.,' ]\d{3})+(?!\d)|\d+)(k\b)?/gi)].map(([, number = "", thousands]) => Number(number.replace(/\D/g, "")) * (thousands ? 1000 : 1));
  return [...digits, ...words(text).flatMap((word) => (NUMBER_WORDS.includes(word) ? [NUMBER_WORDS.indexOf(word) + 1] : []))];
}

/** The values a quote names, as code reads them. For languages nothing can be read: the quote is only shown. */
const READERS: Record<Exclude<ReadFilter, "languages">, { read(quote: string): (string | number)[]; lacks: string }> = {
  countries: { read: namedCountries, lacks: "names no country, and no city that code knows. Quote the place that does, or leave the filter open" },
  work_formats: { read: (quote) => FORMAT_WORDS.flatMap(([format, pattern]) => (pattern.test(quote) ? [format] : [])), lacks: "does not say how the work is done: quote the passage with remote, hybrid or office, or leave the filter open" },
  company_size: { read: (quote) => (PEOPLE.test(quote) ? numbersIn(quote) : []), lacks: "names no number of employees: quote it together with its words, such as \"a team of 40 people\", or leave the filter open" },
  years_of_experience: { read: (quote) => (YEARS.test(quote) ? numbersIn(quote) : []), lacks: 'names no number of years: quote it together with its words, such as "3+ years of experience", or leave the filter open' },
};

/** What is known about one example. */
interface Known {
  name: string;
  countries: string[];
  work_formats: string[];
  /** Null when neither the source nor code could tell. */
  language: string | null;
  company_size: Numbers;
  years_of_experience: Numbers;
}
interface Numbers {
  range: Range | null;
  quoted: number[];
}

const endsOf = ({ range, quoted }: Numbers): number[] => [...(range ? [range.min, range.max].filter((end) => end !== null) : []), ...quoted];
const isIn = (value: number, { min, max }: Range): boolean => value >= (min ?? 0) && value <= (max ?? Infinity);
const overlaps = (a: Range, b: Range): boolean => (a.min ?? 0) <= (b.max ?? Infinity) && (b.min ?? 0) <= (a.max ?? Infinity);
const rangeText = ({ min, max }: Range): string => (min === null ? `up to ${max}` : max === null ? `from ${min}` : `${min} to ${max}`);

/** Every violation, so that the model can fix all of them at once. */
export function checkProposal({ filters, titles_not_met, read }: ProposalAnswer, given: GivenExample[]): string[] {
  const violations: string[] = [];
  const byName = new Map(given.map((example) => [example.name, example]));
  const names = given.map(({ name }) => name).join(", ");
  const quotedFor = new Set<string>();
  /** The passage of each example that says that one can work from anywhere or from a large region. */
  const wideQuotes = new Map<string, string>();
  const known = new Map(
    given.map(({ name, facts }): [string, Known] => [
      name,
      {
        name,
        countries: [...(facts.countries ?? [])],
        work_formats: facts.work_format ? [facts.work_format] : [],
        language: facts.language,
        company_size: { range: facts.company_size, quoted: [] },
        years_of_experience: { range: facts.years_of_experience, quoted: [] },
      },
    ]),
  );

  read?.forEach(({ example: name, filter, quote }, i) => {
    const at = `/output/read/${i}`;
    const about = ` (${filter} of ${name})`;
    const example = byName.get(name);
    if (!example) {
      violations.push(`${at}/example: there is no "${name}" in this step, only ${names}`);
      return;
    }
    // The quote is its own label: what it has to show is read out of it below.
    const wrong = wrongQuote(quote, quote, example);
    if (wrong) {
      violations.push(`${at}/quote${about}: ${wrong}. Copy it again from the file, or take the entry out and leave the filter open`);
      return;
    }
    if (filter === "languages") return;
    if (filter === "countries" && isWide(quote)) {
      wideQuotes.set(name, quote);
      return;
    }
    const values = READERS[filter].read(quote);
    if (values.length === 0) violations.push(`${at}/quote${about}: ${READERS[filter].lacks}`);
    const said = known.get(name)!;
    // The text counts when the source says something else, so what is quoted from it takes the place of the fact.
    if (values.length > 0 && !quotedFor.has(`${filter} ${name}`)) {
      quotedFor.add(`${filter} ${name}`);
      if (filter === "countries" || filter === "work_formats") said[filter] = [];
      else said[filter] = { range: null, quoted: [] };
    }
    if (filter === "countries" || filter === "work_formats") said[filter].push(...(values as string[]));
    else said[filter].quoted.push(...(values as number[]));
  });
  const all = [...known.values()];

  checkTitles(filters, titles_not_met, given, names, violations);

  checkOpen(filters, all, violations);
  checkWide(filters.countries.value, given, quotedFor, wideQuotes, violations);

  const wayOut = "Add an entry to `read` whose quote names it, or take it out. A filter that no example answers is null";
  for (const filter of ["countries", "work_formats"] as const) {
    const proposed: readonly string[] | null = filters[filter].value;
    if (!proposed) continue;
    const at = `/output/filters/${filter}/value`;
    proposed.forEach((value, i) => {
      if (!all.some((example) => example[filter].includes(value))) violations.push(`${at}/${i}: no example shows "${value}". ${wayOut}`);
    });
    for (const { name, [filter]: values } of all) {
      if (values.length > 0 && !values.some((value) => proposed.includes(value))) violations.push(`${at}: would drop ${name}, which has ${[...new Set(values)].join(", ")}. Add one of these, or make the filter null`);
    }
  }

  const languages = filters.languages.value;
  if (languages) {
    const at = "/output/filters/languages/value";
    // Where code cannot tell the language of a text, a quote from it is the most there can be.
    const isShown = all.some(({ name, language }) => language === null && read?.some((entry) => entry.filter === "languages" && entry.example === name));
    languages.forEach((code, i) => {
      if (!isShown && !all.some(({ language }) => language !== null && languageKey(language) === languageKey(code))) violations.push(`${at}/${i}: no example is written in "${code}". Take it out. A filter that no example answers is null`);
    });
    for (const { name, language } of all) {
      if (language !== null && !languages.some((code) => languageKey(code) === languageKey(language))) violations.push(`${at}: would drop ${name}, which is written in "${language}". Add it, or make the filter null`);
    }
  }

  for (const filter of ["company_size", "years_of_experience"] as const) {
    const proposed = filters[filter].value;
    if (!proposed) continue;
    const at = `/output/filters/${filter}/value`;
    const { min, max } = proposed;
    if (min === null && max === null) violations.push(`${at}: has no minimum and no maximum. Make the whole filter null instead`);
    if (min !== null && max !== null && min > max) violations.push(`${at}: the minimum ${min} is above the maximum ${max}`);
    const numbers = [...new Set(all.flatMap((example) => endsOf(example[filter])))].sort((a, b) => a - b);
    for (const end of ["min", "max"] as const) {
      const value = proposed[end];
      if (value !== null && !numbers.includes(value)) violations.push(`${at}/${end}: ${value} is no number of an example${numbers.length > 0 ? `, they have ${numbers.join(", ")}` : ""}. Use one of theirs, add an entry to \`read\` whose quote names it, or make this end null`);
    }
    for (const { name, [filter]: values } of all) {
      const ends = endsOf(values);
      const isFound = (values.range !== null && overlaps(values.range, proposed)) || values.quoted.some((value) => isIn(value, proposed));
      if (ends.length > 0 && !isFound) violations.push(`${at}: would drop ${name}, which has ${values.range ? rangeText(values.range) : ends.join(", ")}. Widen it, or make the filter null`);
    }
  }
  return violations;
}

const hasValue = (example: Known, filter: "countries" | "work_formats" | "company_size" | "years_of_experience"): boolean =>
  filter === "countries" || filter === "work_formats" ? example[filter].length > 0 : endsOf(example[filter]).length > 0;

/** The reasons, and what most examples have to say: a filter from a few of them hides vacancies like the others. */
function checkOpen(filters: ProposalAnswer["filters"], all: Known[], violations: string[]): void {
  for (const name of ["titles_exclude", "countries", "work_formats", "company_size", "years_of_experience", "languages"] as const) {
    const { value, reason } = filters[name];
    const at = `/output/filters/${name}`;
    if (value !== null && reason === null) violations.push(`${at}/reason: say in one sentence why the filter is set`);
    if (name === "titles_exclude" || name === "languages") continue;
    const saying = all.filter((example) => hasValue(example, name));
    if (value === null && reason === null && saying.length > 0) violations.push(`${at}/reason: ${listOf(saying)} ${saying.length === 1 ? "says" : "say"} something about it. Say in one sentence what was seen and why the filter stays open`);
    if (value !== null && name !== "countries" && saying.length > 0 && saying.length * 2 <= all.length) {
      violations.push(`${at}/value: only ${saying.length} of ${all.length} examples say it (${listOf(saying)}), and most have to. Make it null and say in its reason what was seen, or add entries to \`read\` with quotes from the others`);
    }
  }
}

const listOf = (examples: { name: string }[]): string => examples.map(({ name }) => name).join(", ");

/** The countries of the others are too narrow for an example that can be done from anywhere, unless its text names countries. */
function checkWide(countries: string[] | null, given: GivenExample[], quotedFor: Set<string>, wideQuotes: Map<string, string>, violations: string[]): void {
  if (!countries) return;
  for (const { name, places } of given) {
    const wide = wideQuotes.get(name) ?? (quotedFor.has(`countries ${name}`) ? undefined : places.find(isWide));
    if (wide !== undefined) violations.push(`/output/filters/countries/value: ${name} is offered in "${wide}", so these countries are too narrow. Make it null and name the countries of the others in its reason. When the text of ${name} limits the countries, add that quote to \`read\``);
  }
}

function checkTitles({ titles_include, titles_exclude }: ProposalAnswer["filters"], notMet: ProposalAnswer["titles_not_met"], given: GivenExample[], names: string, violations: string[]): void {
  const include = titles_include.value;
  const at = "/output/filters/titles_include/value";
  const inTitle = (term: string, title: string): boolean => titleMatcher([term])(title);
  include.forEach((title, i) => {
    if (isBroadTitle(title)) violations.push(`${at}/${i}: "${title}" finds nearly every vacancy. Say what kind of work it is, such as "Data Engineer", or take it out`);
    const wider = include.find((other, n) => n !== i && inTitle(other, title) && (n < i || !inTitle(title, other)));
    if (wider !== undefined) violations.push(`${at}/${i}: "${title}" finds nothing that "${wider}" does not find already. Take one of them out`);
  });

  const isFound = titleMatcher(include);
  const explained = new Set<string>();
  notMet?.forEach(({ example: name }, i) => {
    const example = given.find((each) => each.name === name);
    if (!example) violations.push(`/output/titles_not_met/${i}/example: there is no "${name}" in this step, only ${names}`);
    else if (explained.has(name)) violations.push(`/output/titles_not_met/${i}/example: "${name}" is there twice`);
    else if (isFound(example.title)) violations.push(`/output/titles_not_met/${i}: the titles do find ${name}, "${example.title}". Take the entry out`);
    explained.add(name);
  });
  const titled = given.filter(({ title }) => words(title).length > 0);
  for (const { name, title } of titled) {
    if (!isFound(title) && !explained.has(name)) violations.push(`${at}: none of the titles is in the title of ${name}, "${title}". Add a part of it as it is written there, or say in \`titles_not_met\` why it is left out`);
  }
  if (titled.length > 0 && !titled.some(({ title }) => isFound(title))) violations.push(`${at}: the search would find none of the examples. At least one title must be a part of an example's title`);

  titles_exclude.value?.forEach((term, i) => {
    const path = `/output/filters/titles_exclude/value/${i}`;
    if (words(term).length === 0) violations.push(`${path}: has no words. Take it out`);
    for (const { name, title } of given) if (inTitle(term, title)) violations.push(`${path}: "${term}" would drop ${name}, "${title}". Take it out`);
    const own = include.find((title) => inTitle(term, title));
    if (own !== undefined) violations.push(`${path}: "${term}" drops everything that "${own}" finds. Take one of them out`);
  });
}
