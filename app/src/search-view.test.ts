// Browser logic of the search that needs no DOM.
// Cases:
// - lists: lines and commas, repeats, a comma inside a company name, entries in quotes;
// - names of countries: any case, accents, other names, "EU"; the EU is the one of the vacancy search;
// - the form: a filter that is not set is left out and the server takes the result; problems by field; there and back;
// - words: the summary, gaps of the sources, runs, starts, refusals and problems without console commands and ids.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countriesIn } from "../../vacancy-search/src/collect/index.ts";
import { SEARCH_VERSION, validateFilters } from "../../vacancy-search/src/contract/index.ts";
import type { SearchFilters } from "../../vacancy-search/src/contract/index.ts";
import type { Refusal } from "../../vacancy-search/src/run/index.ts";
import type { RunEntry } from "./search.ts";
import type { SearchStart } from "./search-starts.ts";
import { EU, LANGUAGES, costNote, filtersOf, filtersSummary, formOf, gapSentences, isStarting, money, parseCompanies, parseList, parseNames, problemWords, refusalWords, rowsFor, runWords, startWords, warningWords } from "./public/search-view.js";

const COUNTRIES = [["PT", "Portugal"], ["CI", "Côte d’Ivoire"], ["GB", "United Kingdom"], ["TR", "Türkiye"], ["DE", "Germany"], ["ES", "Spain"]].map(([code = "", name = ""]) => ({ code, name }));
const EMPTY = formOf(null);
const NOT_SET: SearchFilters = {
  schema_version: SEARCH_VERSION, titles_include: ["Engineer"], titles_exclude: null, countries: null, work_formats: null, company_size: null,
  years_of_experience: null, languages: null, posted_within_days: null, companies_exclude: null, exclude_agencies: null, limit: 100,
};

test("lists are typed with lines or commas", () => {
  assert.deepEqual(parseList(" AI Engineer, LLM  Engineer\n\nai engineer;Data, "), ["AI Engineer", "LLM Engineer", "Data"]);
  assert.deepEqual(parseCompanies("Acorn, Inc., Birch\nOak, GmbH\nCo-op, Incubator"), ["Acorn Inc.", "Birch", "Oak GmbH", "Co-op", "Incubator"]);
});

test("a title with a comma stays one title", () => {
  assert.deepEqual(parseList('"Director, Engineering", AI Engineer\n "VP; Data" \nLead "AI" Engineer, "open'), ["Director, Engineering", "AI Engineer", "VP; Data", 'Lead "AI" Engineer', '"open']);
  const saved = { ...NOT_SET, titles_include: ["Director, Engineering", "AI Engineer", 'Lead, "AI"'], titles_exclude: ["Head; Sales"], companies_exclude: ["Acorn, Inc.", "Birch, Oak and Sons", "Elm Inc."] };
  const { filters, problems } = filtersOf(formOf(saved));
  assert.deepEqual(problems, []);
  assert.deepEqual([filters.titles_include, filters.titles_exclude, filters.companies_exclude], [saved.titles_include, saved.titles_exclude, saved.companies_exclude]);
  assert.match(filtersSummary(saved, COUNTRIES), /^"Director, Engineering", AI Engineer, /);
  // Changed and saved again and again.
  assert.deepEqual(formOf({ ...NOT_SET, ...filters }), formOf(saved));
});

test("countries and languages are found by name", () => {
  assert.deepEqual(parseNames("portugal, TURKEY, turkiye, uk, Narnia", COUNTRIES), { codes: ["PT", "TR", "GB"], unknown: ["Narnia"] });
  assert.deepEqual(parseNames("eu, Spain", COUNTRIES).codes, EU);
  assert.deepEqual([...EU].sort(), [...(countriesIn("EU") ?? [])].sort());
  assert.deepEqual(parseNames("English, norwegian, EU", LANGUAGES), { codes: ["en", "nb"], unknown: ["EU"] });
});

test("the form gives filters that the server takes, and shows them again", () => {
  const { filters, problems } = filtersOf({ ...EMPTY, titles: "Engineer" });
  assert.deepEqual([filters, problems], [{ titles_include: ["Engineer"], limit: 100 }, []]);
  const all = {
    titles: "Engineer\nDeveloper", withoutTitles: "Intern", countries: ["PT"], formats: ["remote" as const], days: "14", limit: "50",
    size: ["", "500"] as [string, string], years: ["0", "5"] as [string, string], languages: ["en"], withoutCompanies: "Acorn", noAgencies: true,
  };
  const saved = validateFilters({ ...NOT_SET, ...filtersOf(all).filters });
  assert.deepEqual([saved.company_size, saved.years_of_experience, saved.exclude_agencies], [{ min: null, max: 500 }, { min: 0, max: 5 }, true]);
  assert.deepEqual(formOf(saved), all);

  const wrong = filtersOf({ ...EMPTY, titles: " , ", days: "0", limit: "", size: ["500", "10"], years: ["?", ""] });
  assert.deepEqual(wrong.problems.map(({ field }) => field).sort(), ["days", "limit", "size", "titles", "years"]);
});

test("the filters in one line", () => {
  const filters = { ...NOT_SET, titles_include: ["AI Engineer", "LLM Engineer"], countries: ["PT", "ES"], work_formats: ["hybrid" as const, "on_site" as const], languages: ["en"] };
  assert.equal(filtersSummary(filters, COUNTRIES), "AI Engineer, LLM Engineer · Portugal, Spain · hybrid, office · English · up to 100 per source");
  assert.match(filtersSummary({ ...NOT_SET, countries: [...EU].reverse() }, COUNTRIES), /· EU ·/);
  assert.match(filtersSummary({ ...NOT_SET, countries: EU.slice(0, 15), company_size: { min: 11, max: null }, posted_within_days: 1 }, COUNTRIES), /15 countries · last 1 day · 11 employees or more/);
});

test("what sources cannot filter, once for those with the same gaps", () => {
  const sentences = gapSentences([
    { source: "ashby", not_applied: ["company_size", "languages"] },
    { source: "lever", not_applied: ["company_size"] },
    { source: "greenhouse", not_applied: ["company_size", "languages"] },
    { source: "linkedin", not_applied: null },
  ]);
  assert.deepEqual(sentences, ["Ashby and Greenhouse do not tell the size of the company and the language, so their vacancies are not filtered by that.", "Lever does not tell the size of the company, so its vacancies are not filtered by that."]);
});

const counts = (change: Partial<NonNullable<RunEntry["counts"]>>) => ({ received: 0, new: 0, known: 0, added: 0, dropped: 0, over_limit: 0, skipped: 0, ...change });
const run = (change: Partial<RunEntry>): RunEntry => ({
  id: "lever-1", source: "lever", status: "succeeded", can_continue: false, is_start_uncertain: false, since: null, warnings: [], created_at: "2026-12-27T10:00:00.000Z",
  started_at: "2026-12-27T10:00:00.000Z", finished_at: "2026-12-27T10:01:00.000Z", counts: null, max_cost_usd: 0, cost_usd: 0, error: null, not_applied: null, ...change,
});

test("a run in words", () => {
  const text = (change: Partial<RunEntry>): string => runWords(run(change)).text;
  assert.equal(text({ status: "running" }), "Searching…");
  assert.equal(text({ status: "running", counts: counts({ received: 1200, added: 1 }) }), "Searching… 1,200 vacancies read, 1 new");
  assert.equal(text({ counts: counts({ received: 40, new: 10, known: 2, added: 12, over_limit: 1 }) }), "12 new of 40 vacancies read. 1 more fits: raise the limit to see it.");
  assert.match(text({ counts: counts({ received: 40, known: 2 }) }), /^Nothing new\. 2 vacancies that fit are in your list already/);
  assert.match(text({ counts: counts({ received: 40, dropped: 40 }) }), /^Nothing fits among 40 vacancies/);
  const paid = { source: "linkedin", max_cost_usd: 1.51 };
  assert.equal(text({ ...paid, cost_usd: 0.752, counts: counts({ received: 5, new: 5, added: 5 }) }), "5 new of 5 vacancies read. It cost $0.75.");
  assert.match(text({ ...paid, status: "failed", can_continue: true, cost_usd: null }), /costs nothing more/);
  assert.match(text({ ...paid, status: "failed", is_start_uncertain: true, cost_usd: null }), /may have run and cost money/);
  assert.match(text({ ...paid, status: "failed", cost_usd: 0 }), /Nothing was paid/);
  assert.match(text({ status: "interrupted", can_continue: true }), /stopped before its end/);
  assert.deepEqual(runWords(run({ status: "failed", error: "No connection" })).details, ["No connection"]);
  assert.deepEqual([money(0), money(0.001), money(1.5)], ["$0.00", "$0.01", "$1.50"]);
});

test("warnings of the program in words of the page", () => {
  assert.equal(warningWords("The board lever/birch (Birch (UK)) was not read: HTTP 500"), "The job page of Birch (UK) could not be read: HTTP 500");
  const crowd = warningWords("30 of the 100 postings are of one company under different titles: Acorn. To leave it out next time, add its name to companies_exclude in the filters");
  assert.ok(crowd.startsWith("30 of 100 vacancies are of one company, Acorn.") && !crowd.includes("companies_exclude"));
  assert.equal(warningWords('2 of 9 records could not be used, for example "7": no title'), "2 of 9 vacancies could not be read.");
  assert.equal(warningWords("Something else"), "Something else");
});

test("refusals and problems have no commands and no ids", () => {
  const start = (refusal: Refusal | null, reason = "npm run search:continue -- linkedin-1 --leave-unfinished"): SearchStart => ({
    id: "s", action: "search", sources: ["linkedin"], started_at: "2026-12-27T10:00:00.000Z", state: "ended", message: null,
    results: [{ source: "linkedin", outcome: "not_started", refusal, reason, run_id: null }],
  });
  for (const refusal of ["no_consent", "too_expensive", "going_on", "unread_results", "uncertain_start", "outdated_price", "stopped"] as const) {
    const words = startWords([start(refusal)], "linkedin");
    assert.ok(words && words.text === refusalWords(refusal, "linkedin") && !/npm|--|linkedin-1/.test(words.text), refusal);
    assert.deepEqual(words.details, []);
  }
  assert.match(startWords([start("source_problem", "APIFY_TOKEN is not set. Put it into vacancy-search/.env")], "linkedin")?.text ?? "", /needs a key of your Apify account/);
  assert.match(problemWords("linkedin", "The run can cost up to 1.51 USD, and only 0.80 USD of the monthly budget at Apify is left").text, /up to \$1\.51, and only \$0\.80/);
  assert.deepEqual(problemWords("lever", "bad file"), { tone: "bad", text: "Lever cannot be searched now.", details: ["bad file"] });
  assert.equal(startWords([start(null)], "lever"), null);
  assert.deepEqual(startWords([{ ...start(null), results: null, message: "newer version" }], "linkedin")?.details, ["newer version"]);
  // The run that was in the way is there: it says itself how it is now.
  for (const refusal of ["going_on", "unread_results", "uncertain_start"] as const) assert.equal(startWords([start(refusal)], "linkedin", run({})), null);
  assert.ok(startWords([start("outdated_price")], "linkedin", run({})));
  // Killed while its run was going on: the run says what can be done.
  assert.equal(startWords([{ ...start(null), results: null, message: "exit code 1" }], "linkedin", run({ status: "interrupted", created_at: "2026-12-27T10:00:01.000Z" })), null);
});

test("a source is starting until its run is there", () => {
  const working: SearchStart = { id: "s", action: "search", sources: ["lever"], started_at: "2026-12-27T12:00:00.000Z", state: "working", results: null, message: null };
  assert.equal(isStarting([working], undefined, "lever"), true);
  assert.equal(isStarting([working], run({}), "lever"), true);
  assert.equal(isStarting([working], run({ status: "running", finished_at: null }), "lever"), false);
  assert.equal(isStarting([working], run({ finished_at: "2026-12-27T12:01:00.000Z" }), "lever"), false);
  assert.equal(isStarting([working], undefined, "ashby"), false);
});

test("a list grows with its lines to a limit", () => {
  assert.deepEqual([rowsFor("", 3), rowsFor("a\nb", 3), rowsFor("a\nb\nc\nd\ne\nf\ng\nh", 3), rowsFor("a\n".repeat(50), 2)], [3, 3, 8, 12]);
});

test("the note at the price says who pays", () => {
  const cost = { source: "linkedin", is_paid: true, max_cost_usd: 1.51, max_results: 300, since: null, not_applied: null, basis: "0", problem: null };
  const now = new Date("2026-12-27T12:00:00Z");
  assert.equal(costNote(cost, now), "At most $1.51 for up to 300 vacancies, taken from your Apify account.");
  assert.match(costNote({ ...cost, since: "2026-12-20T12:00:00Z" }, now), /published since 20 Dec: you have the older ones/);
});
