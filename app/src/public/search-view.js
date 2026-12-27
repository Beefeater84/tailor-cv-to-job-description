// Pure logic of the search on the page: from the form to the filters and back, and the words for filters, sources, runs
// and refusals. No DOM, so it is tested in Node.

/** @import { FilterName, SearchFilters, WorkFormat } from "../../../vacancy-search/src/contract/index.ts" */
/** @import { Refusal } from "../../../vacancy-search/src/run/index.ts" */
/** @import { CostEntry, RunEntry } from "../search.ts" */
/** @import { SearchStart } from "../search-starts.ts" */

/** @typedef {{ code: string, name: string }} Named A country or a language. */

/**
 * What the form holds, as the user has typed it.
 * @typedef {object} FormValues
 * @property {string} titles
 * @property {string} withoutTitles
 * @property {string[]} countries Codes.
 * @property {WorkFormat[]} formats
 * @property {string} days
 * @property {string} limit
 * @property {[string, string]} size
 * @property {[string, string]} years
 * @property {string[]} languages Codes.
 * @property {string} withoutCompanies
 * @property {boolean} noAgencies
 */

/** @typedef {{ field: keyof FormValues, text: string }} Problem */

/** The countries of the European Union. */
export const EU = "AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split(" ");

/** The languages the form offers. */
const LANGUAGE_CODES = "ar bg bn ca cs da de el en es et fa fi fr he hi hr hu id is it ja ko lt lv ms nb nl pl pt ro ru sk sl sq sr sv th tr uk vi zh".split(" ");

export const DEFAULT_LIMIT = 100;

/** Other names people type. */
const ALIASES = /** @type {Record<string, string>} */ ({ usa: "US", us: "US", america: "US", uk: "GB", "great britain": "GB", england: "GB", turkey: "TR", holland: "NL", "czech republic": "CZ", uae: "AE", korea: "KR", norwegian: "nb" });

/** @param {string} text */
const fold = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const FORMATS = /** @type {Record<WorkFormat, string>} */ ({ on_site: "office", hybrid: "hybrid", remote: "remote" });
export const formatWord = (/** @type {WorkFormat} */ format) => FORMATS[format];

const languageNames = new Intl.DisplayNames("en", { type: "language" });
/** @type {Named[]} */
export const LANGUAGES = LANGUAGE_CODES.map((code) => ({ code, name: code === "nb" ? "Norwegian" : (languageNames.of(code) ?? code) })).sort((a, b) => a.name.localeCompare(b.name, "en"));
/** @param {string} code */
export const languageName = (code) => LANGUAGES.find((known) => known.code === code)?.name ?? languageNames.of(code) ?? code;

/** An entry in quotes, or the text up to the next line or comma. */
const ENTRIES = /[^\S\n]*"((?:[^"\n]|"")+)"(?=[^\S\n]*(?:[\n,;]|$))|[^\n,;]+/g;

/** One entry per line or with commas; one in quotes may have a comma. The same one in other letters counts once. @param {string} text */
export function parseList(text) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const [part, quoted] of text.matchAll(ENTRIES)) {
    const entry = (quoted?.replaceAll('""', '"') ?? part).replace(/\s+/g, " ").trim();
    if (entry && !found.has(entry.toLowerCase())) found.set(entry.toLowerCase(), entry);
  }
  return [...found.values()];
}

/** An entry as `parseList` reads it again: in quotes when it would come apart. @param {string} entry */
const typedEntry = (entry) => (/[,;"]/.test(entry) ? `"${entry.replace(/\s+/g, " ").replaceAll('"', '""')}"` : entry);

/** Like `parseList`, but the comma in "Acorn, Inc." is a part of the name. @param {string} text */
export const parseCompanies = (text) => parseList(text.replace(/"(?:[^"\n]|"")+"|,\s*(?=(?:inc|llc|ltd|limited|gmbh|corp|co|plc|lda|s\.?a|s\.?l|b\.?v)\b\.?\s*(?:[\n,;]|$))/gi, (match) => (match.startsWith(",") ? " " : match)));

/**
 * The codes of the typed names, and the names nobody knows. "EU" stands for its countries when there are any.
 * @param {string} text
 * @param {Named[]} known
 */
export function parseNames(text, known) {
  /** @type {string[]} */
  const codes = [];
  /** @type {string[]} */
  const unknown = [];
  for (const entry of parseList(text)) {
    const wanted = fold(entry);
    const isEu = ["eu", "european union"].includes(wanted) && known.some(({ code }) => code === "PT");
    const found = known.find(({ code, name }) => fold(name) === wanted || code === ALIASES[wanted]);
    if (isEu) codes.push(...EU);
    else if (found) codes.push(found.code);
    else unknown.push(entry);
  }
  return { codes: [...new Set(codes)], unknown };
}

/** @param {string} text @returns {number | null | undefined} null when empty, undefined when it is no whole number */
const whole = (text) => (text.trim() === "" ? null : /^\d{1,9}$/.test(text.trim()) ? Number(text) : undefined);

/**
 * The filters to save. A filter that is not set is left out.
 * @param {FormValues} form
 * @returns {{ filters: Partial<SearchFilters>, problems: Problem[] }}
 */
export function filtersOf(form) {
  /** @type {Problem[]} */
  const problems = [];
  /** @param {keyof FormValues} field @param {string} text */
  const wrong = (field, text) => void problems.push({ field, text });
  /** @param {"size" | "years"} field */
  const range = (field) => {
    const [min, max] = form[field].map(whole);
    if (min === undefined || max === undefined) return wrong(field, "Use whole numbers, for example 10.");
    if (min === null && max === null) return null;
    if (min !== null && max !== null && min > max) return wrong(field, "The first number is higher than the second.");
    return { min, max };
  };
  const titles = parseList(form.titles);
  if (titles.length === 0) wrong("titles", "Enter at least one job title.");
  const days = whole(form.days);
  if (days === undefined || days === 0) wrong("days", "Use a whole number of days, 1 or more.");
  const limit = whole(form.limit);
  if (!limit) wrong("limit", "Use a whole number, 1 or more.");
  const all = {
    titles_include: titles,
    titles_exclude: parseList(form.withoutTitles),
    countries: form.countries,
    work_formats: form.formats,
    company_size: range("size"),
    years_of_experience: range("years"),
    languages: form.languages,
    posted_within_days: days,
    companies_exclude: parseCompanies(form.withoutCompanies),
    exclude_agencies: form.noAgencies || null,
    limit,
  };
  const set = Object.entries(all).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined));
  return { filters: Object.fromEntries(set), problems };
}

/** What the form shows for saved filters; for none, an empty form. @param {SearchFilters | null} filters @returns {FormValues} */
export function formOf(filters) {
  /** @param {{ min: number | null, max: number | null } | null | undefined} range @returns {[string, string]} */
  const ends = (range) => [String(range?.min ?? ""), String(range?.max ?? "")];
  /** @param {string[] | null | undefined} list */
  const lines = (list) => (list ?? []).map(typedEntry).join("\n");
  return {
    titles: lines(filters?.titles_include),
    withoutTitles: lines(filters?.titles_exclude),
    countries: filters?.countries ?? [],
    formats: filters?.work_formats ?? [],
    days: String(filters?.posted_within_days ?? ""),
    limit: String(filters?.limit ?? DEFAULT_LIMIT),
    size: ends(filters?.company_size),
    years: ends(filters?.years_of_experience),
    languages: filters?.languages ?? [],
    withoutCompanies: lines(filters?.companies_exclude),
    noAgencies: filters?.exclude_agencies ?? false,
  };
}

const MAX_ROWS = 12;
/** The rows of a list field: all its lines are seen, to a limit. @param {string} text @param {number} least */
export const rowsFor = (text, least) => Math.min(MAX_ROWS, Math.max(least, text.trimEnd().split("\n").length));

/** @param {number} count @param {string} one @param {string} [many] */
export const counted = (count, one, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** @param {string[]} list */
export const listed = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** @param {{ min: number | null, max: number | null }} range @param {string} unit */
const between = ({ min, max }, unit) => (min === null ? `up to ${max} ${unit}` : max === null ? `${min} ${unit} or more` : `${min} to ${max} ${unit}`);

/** @param {string[]} list */
const short = (list) => `${list.slice(0, 3).map(typedEntry).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;

/** @param {string[]} codes @param {Named[]} known */
function countriesText(codes, known) {
  if (codes.length === EU.length && EU.every((code) => codes.includes(code))) return "EU";
  return codes.length > 3 ? `${codes.length} countries` : codes.map((code) => known.find((country) => country.code === code)?.name ?? code).join(", ");
}

/** @param {string[]} formats */
const formatsText = (formats) => formats.map((format) => formatWord(/** @type {WorkFormat} */ (format))).join(", ");

/** The whole value of one filter that can be proposed, in words. @param {SearchFilters} filters @param {"titles_include" | "titles_exclude" | "countries" | "work_formats" | "company_size" | "years_of_experience" | "languages"} name @param {Named[]} countries */
export function filterText(filters, name, countries) {
  if (name === "company_size" || name === "years_of_experience") return filters[name] ? between(filters[name], name === "company_size" ? "employees" : "years") : "";
  const list = filters[name] ?? [];
  if (name === "countries") return countriesText(list, countries);
  return name === "work_formats" ? formatsText(list) : name === "languages" ? list.map(languageName).join(", ") : list.map(typedEntry).join(", ");
}

/** The filters in one line. @param {SearchFilters} filters @param {Named[]} countries */
export function filtersSummary(filters, countries) {
  const { titles_include, titles_exclude, work_formats, company_size, years_of_experience, languages, posted_within_days, companies_exclude, exclude_agencies, limit } = filters;
  return [
    short(titles_include),
    titles_exclude && `without ${short(titles_exclude)}`,
    filters.countries && countriesText(filters.countries, countries),
    work_formats?.map(formatWord).join(", "),
    languages?.map(languageName).join(", "),
    posted_within_days && `last ${counted(posted_within_days, "day")}`,
    company_size && between(company_size, "employees"),
    years_of_experience && `${between(years_of_experience, "years")} of experience`,
    companies_exclude && `without ${counted(companies_exclude.length, "company", "companies")}`,
    exclude_agencies && "no agencies",
    `up to ${limit.toLocaleString("en")} per source`,
  ].filter(Boolean).join(" · ");
}

const LABELS = /** @type {Record<string, string>} */ ({ linkedin: "LinkedIn", ashby: "Ashby", greenhouse: "Greenhouse", lever: "Lever" });
/** @param {string} source */
export const sourceLabel = (source) => LABELS[source] ?? source.charAt(0).toUpperCase() + source.slice(1);

/** @param {number} amount in USD */
export const money = (amount) => `$${(amount > 0 ? Math.max(amount, 0.01) : 0).toFixed(2)}`;

const UNKNOWN = /** @type {Partial<Record<FilterName, string>>} */ ({
  countries: "the country",
  work_formats: "office or remote",
  company_size: "the size of the company",
  years_of_experience: "the years of experience",
  languages: "the language",
  posted_within_days: "the date",
  exclude_agencies: "whether it is an agency",
});

/**
 * What the sources cannot filter, one sentence for the sources with the same gaps.
 * @param {{ source: string, not_applied: FilterName[] | null }[]} entries
 */
export function gapSentences(entries) {
  /** @type {Map<string, string[]>} */
  const byGap = new Map();
  for (const { source, not_applied } of entries) {
    if (!not_applied?.length) continue;
    const gap = listed(not_applied.map((name) => UNKNOWN[name] ?? name.replaceAll("_", " ")));
    byGap.set(gap, [...(byGap.get(gap) ?? []), sourceLabel(source)]);
  }
  return [...byGap].map(([gap, sources]) => `${listed(sources)} ${sources.length === 1 ? "does" : "do"} not tell ${gap}, so ${sources.length === 1 ? "its" : "their"} vacancies are not filtered by that.`);
}

/** The words for a time: the hour for today, else the day too. @param {string} iso @param {Date} now */
export function whenText(iso, now) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return `today at ${time}`;
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) })} at ${time}`;
}

/** @typedef {{ tone: "" | "good" | "warn" | "bad", text: string, details: string[] }} Words `details` are the words of the program, to be folded. */

/** @param {RunEntry} run */
export const isGoing = ({ status }) => status === "queued" || status === "running";

/** Whether results are paid for and can still be read. @param {RunEntry} run */
export const isUnread = ({ can_continue, max_cost_usd }) => can_continue && max_cost_usd > 0;

/** How a run goes on, or how it ended and what to do. @param {RunEntry} run @returns {Words} */
export function runWords(run) {
  const { source, status, counts, can_continue, is_start_uncertain, error, cost_usd } = run;
  const isPaid = run.max_cost_usd > 0;
  const details = [...(error ? [error] : []), ...run.warnings.map(warningWords)];
  const looked = counts ? counted(counts.received, "vacancy", "vacancies") : "";
  if (isGoing(run)) return { tone: "", text: counts ? `Searching… ${looked} read, ${counts.added.toLocaleString("en")} new` : "Searching…", details };
  if (status === "succeeded") {
    const { received = 0, added = 0, known = 0, over_limit = 0 } = counts ?? {};
    const inList = (counts?.new ?? 0) + known - added;
    const result =
      added > 0 ? `${added.toLocaleString("en")} new of ${looked} read.`
      : inList > 0 ? `Nothing new. ${counted(inList, "vacancy that fits is", "vacancies that fit are")} in your list already.`
      : received > 0 ? `Nothing fits among ${looked}. Try other titles or fewer filters.`
      : "Nothing was found. Try other titles or fewer filters.";
    const cut = over_limit > 0 ? ` ${counted(over_limit, "more fits", "more fit")}: raise the limit to see ${over_limit === 1 ? "it" : "them"}.` : "";
    return { tone: "", text: `${result}${cut}${isPaid && cost_usd !== null ? ` It cost ${money(cost_usd)}.` : ""}`, details };
  }
  if (is_start_uncertain) return { tone: "bad", text: refusalWords("uncertain_start", source), details };
  if (can_continue && isPaid) return { tone: "warn", text: refusalWords("unread_results", source), details };
  if (status === "interrupted") return { tone: "warn", text: "The search stopped before its end. What was found is in the list.", details };
  const kept = counts && counts.added > 0 ? " What was found before is in the list." : "";
  return { tone: "bad", text: `The search failed.${kept} ${isPaid ? (cost_usd === 0 ? "Nothing was paid." : cost_usd === null ? "" : `It cost ${money(cost_usd)}.`) : "Try again in a few minutes."}`.trim(), details };
}

/** A warning of the program in the words of the page. @param {string} warning */
export function warningWords(warning) {
  const board = /^The board \S+ \((.+)\) was not read: (.+)$/s.exec(warning);
  if (board) return `The job page of ${board[1]} could not be read: ${board[2]}`;
  const crowd = /^(\d+) of the (\d+) postings are of one company under different titles: (.+)\. To leave it out/s.exec(warning);
  if (crowd) return `${crowd[1]} of ${crowd[2]} vacancies are of one company, ${crowd[3]}. To see others, add it to “Companies to leave out” in the filters.`;
  const lost = /^(\d+) of (\d+) records could not be used/.exec(warning);
  if (lost) return `${lost[1]} of ${lost[2]} vacancies could not be read.`;
  return warning;
}

/** Why a source was not asked, and what to do. @param {Refusal | null} refusal @param {string} source */
export function refusalWords(refusal, source) {
  const label = sourceLabel(source);
  switch (refusal) {
    case "no_consent":
      return `${label} costs money. Check the price and accept it first. Nothing was paid.`;
    case "too_expensive":
      return "The price is higher now than the one you accepted. Nothing was started or paid. Check the new price.";
    case "going_on":
      return `A search of ${label} is still going on. Wait until it has ended.`;
    case "unread_results":
      return "The search broke off after it was paid for. Get its results first: that costs nothing more.";
    case "uncertain_start":
      return "The search broke off at its start. It may have run and cost money: look at the runs in your Apify account.";
    case "outdated_price":
      return `The filters were changed, or ${label} was searched again, after you saw the price. Nothing was started or paid. Check the price again.`;
    case "stopped":
      return "The search was stopped before its start. Nothing was paid.";
    case "source_problem":
      return `${label} cannot be searched now.`;
    default:
      return `The search of ${label} did not start.`;
  }
}

/** Why the price of a source is not known, or why it cannot be used. @param {string} source @param {string} problem @returns {Words} */
export function problemWords(source, problem) {
  const label = sourceLabel(source);
  if (/APIFY_TOKEN is not set/.test(problem)) return { tone: "warn", text: `${label} is searched through the paid service Apify. It needs a key of your Apify account, and there is none yet.`, details: [problem] };
  const budget = /up to ([\d.]+) USD, and only (-?[\d.]+) USD of the monthly budget/.exec(problem);
  if (budget) return { tone: "warn", text: `The search can cost up to $${budget[1]}, and only $${budget[2]} of your monthly budget at Apify is left. Lower the number of vacancies in the filters, or raise the budget at Apify.`, details: [] };
  return { tone: "bad", text: refusalWords("source_problem", source), details: [problem] };
}

/**
 * What the last start says about a source that did not come to a run; null when there is nothing to say.
 * @param {SearchStart[]} starts
 * @param {string} source
 * @param {RunEntry} [last] the last run of the source
 * @returns {Words | null}
 */
export function startWords(starts, source, last) {
  const start = starts.find(({ sources }) => sources.includes(source));
  if (!start || start.state === "working") return null;
  // The search broke off after the run had begun: the run knows more.
  if (!start.results && last && last.created_at >= start.started_at) return null;
  if (!start.results) return { tone: "bad", text: "The search broke off. Try again; if it happens again, the details say why.", details: start.message ? [start.message] : [] };
  const result = start.results.find((one) => one.source === source);
  if (!result || result.run_id !== null || result.outcome === "succeeded") return null;
  // Another run was in the way then. That run itself says how it is now: it may be over.
  if (last && (result.refusal === "going_on" || result.refusal === "unread_results" || result.refusal === "uncertain_start")) return null;
  if (result.refusal === "source_problem" && result.reason) return problemWords(source, result.reason);
  return { tone: "warn", text: refusalWords(result.refusal, source), details: result.refusal || !result.reason ? [] : [result.reason] };
}

/** Whether a start works on a source that has not come to its run yet. @param {SearchStart[]} starts @param {RunEntry | undefined} last the last run of the source @param {string} source */
export function isStarting(starts, last, source) {
  const start = starts.find(({ sources, state }) => state === "working" && sources.includes(source));
  if (!start || (last && isGoing(last))) return false;
  return !last || (last.finished_at ?? last.created_at) < start.started_at;
}

/** What the price means. @param {CostEntry} cost @param {Date} now */
export function costNote({ max_cost_usd, max_results, since }, now) {
  return [
    `At most ${money(max_cost_usd ?? 0)}${max_results === null ? "" : ` for up to ${counted(max_results, "vacancy", "vacancies")}`}, taken from your Apify account.`,
    ...(since ? [`It asks only for vacancies published since ${whenText(since, now).replace(/ at .*/, "")}: you have the older ones.`] : []),
  ].join(" ");
}
