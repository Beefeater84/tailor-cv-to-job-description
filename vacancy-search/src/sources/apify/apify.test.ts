// LinkedIn through Apify, against a local fake of its API.
// Cases:
// - filters become the input of the actor; what it applies roughly is left to code too; days and few results are rounded up;
// - the price: the tier of the account, the highest one when the tier is not known, the pricing that is valid now;
// - a run that does not fit into the rest of the budget is not started, and the message says both numbers;
// - a record becomes a posting; levels and salaries that are not sure are left out; a record that cannot be used is counted;
// - a run: the hard limit of the cost, the id is told before waiting, pages of 100, the cost when it is final;
// - the cost is never less than the results cost, however long Apify shows only the start or when the price is not known;
// - no field about recruiters is asked for;
// - an interrupted run is continued without a start, also one that failed at Apify: its results are given, then the error;
// - an abort stops the run at Apify; so does an id that could not be stored;
// - a failure of that abort is told with the id of the run;
// - a start without an answer is not repeated, reading is; a start that was refused is told as one that cost nothing;
// - the token goes only to api.apify.com, not after a redirect, and is in no error.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { NotStartedError } from "../../collect/index.ts";
import { searchFilters } from "../../collect/testing.ts";
import type { SearchFilters } from "../../contract/index.ts";
import { collectAll, fakeApi } from "../testing.ts";
import type { Answer, Received } from "../testing.ts";
import { createApifySource } from "./index.ts";
import { actorInput } from "./input.ts";
import { postingOf } from "./posting.ts";
import { actorPrice, maxCost } from "./price.ts";

const TOKEN = "secret_token_1";
const NOW = new Date("2026-12-20T09:00:00Z");

const record = (id: number, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  linkedin_id: id,
  url: `https://jobs.example/${id}`,
  title: "Engineer",
  organization: "Acorn",
  description_html: "<p>We need TypeScript.</p>",
  ...change,
});

const tiers = (free: number, bronze: number): unknown => ({ FREE: { tieredEventPriceUsd: free }, BRONZE: { tieredEventPriceUsd: bronze } });
const pricing = (startedAt: string, free: number, bronze: number): unknown => ({
  pricingModel: "PAY_PER_EVENT",
  startedAt,
  pricingPerEvent: {
    actorChargeEvents: {
      "apify-actor-start": { eventTitle: "Start", eventPriceUsd: 0.01 },
      "apify-default-dataset-item": { eventTitle: "Result", eventTieredPricingUsd: tiers(free, bronze) },
    },
  },
});
const ACTOR = { pricingInfos: [pricing("2026-01-01T00:00:00Z", 0.5, 0.4), pricing("2026-06-01T00:00:00Z", 0.005, 0.004), pricing("2027-01-01T00:00:00Z", 9, 9)] };

interface State {
  /** The states of the run, one for each question; the last one stays. */
  statuses: string[];
  items: unknown[];
  used: number;
  tier: string | null;
  /** How often the answer about the ended run still shows only the price of the start. */
  lateCosts: number;
  /** Answers in place of the usual ones. */
  answer?: (request: Received) => Answer | null;
}

/** Apify with one run, whose cost is final only some questions after its end. */
async function fakeApify(t: TestContext, change: Partial<State> = {}) {
  const state: State = { statuses: ["RUNNING", "SUCCEEDED"], items: [record(1)], used: 1, tier: "FREE", lateCosts: 1, ...change };
  let costQuestions = 0;
  const run = (status: string, isFinal: boolean): Answer => ({
    json: {
      data: {
        id: "Run1",
        status,
        statusMessage: status === "FAILED" ? "out of memory" : null,
        defaultDatasetId: "Data1",
        usageTotalUsd: isFinal ? (10 + state.items.length * 5) / 1000 : 0.01,
        startedAt: "2026-12-20T08:00:00Z",
      },
    },
  });
  const { fetch, requests } = await fakeApi(t, (request) => {
    const special = state.answer?.(request);
    if (special) return special;
    const { method, url } = request;
    const path = url.pathname.replace("/v2/", "");
    if (path === "users/me") return { json: { data: { email: "someone@acorn.example", plan: { id: "SOME", tier: state.tier } } } };
    if (path === "users/me/limits") return { json: { data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: state.used } } } };
    if (method === "GET" && path.startsWith("acts/")) return { json: { data: ACTOR } };
    if (method === "POST" && path.endsWith("/runs")) return run("READY", false);
    if (path === "actor-runs/Run1/abort") return run("ABORTING", false);
    if (path === "actor-runs/Run1") {
      if (state.statuses.length > 1) return run(state.statuses.shift()!, false);
      return run(state.statuses[0]!, costQuestions++ >= state.lateCosts);
    }
    if (path === "datasets/Data1/items") {
      const offset = Number(url.searchParams.get("offset"));
      return { json: state.items.slice(offset, offset + Number(url.searchParams.get("limit"))) };
    }
    return { json: { error: { message: `no ${path}` } }, status: 404 };
  });
  const source = createApifySource({ token: TOKEN, fetch, pauseMs: 1, now: () => NOW });
  const paths = (method: string): string[] => requests.filter((request) => request.method === method).map(({ url }) => url.pathname.replace("/v2/", ""));
  return { source, requests, paths };
}

const request = (change: Partial<SearchFilters> = {}) => ({ filters: searchFilters(change), since: null });
const PLAN = { filter_use: { by_source: null, by_code: null, not_applied: null }, max_cost_usd: 0.51, max_results: 100 };
const START = "acts/fantastic-jobs~advanced-linkedin-job-search-api/runs";

test("filters become the input of the actor", () => {
  const filters = searchFilters({
    titles_exclude: ["Intern"],
    countries: ["DE", "TR"],
    work_formats: ["hybrid", "remote"],
    company_size: { min: 11, max: null },
    years_of_experience: { min: 3, max: 6 },
    languages: ["en", "pt"],
    posted_within_days: 3,
    companies_exclude: ["Oldharbour"],
    exclude_agencies: true,
    limit: 300,
  });
  assert.deepEqual(actorInput({ filters, since: null }, NOW), {
    input: {
      timeRange: "7d",
      datePostedAfter: "2026-12-16",
      limit: 300,
      descriptionType: "html",
      titleSearch: ["Engineer"],
      titleExclusionSearch: ["Intern"],
      locationSearch: ["Germany", "Türkiye", "Turkey"],
      aiWorkArrangementFilter: ["Hybrid", "Remote OK", "Remote Solely"],
      organizationEmployeesGte: 11,
      aiExperienceLevelFilter: ["2-5", "5-10"],
      aiLanguageFilter: ["English", "Portuguese"],
      organizationExclusionSearch: ["Oldharbour"],
      removeAgency: true,
    },
    results: 300,
    filterUse: {
      by_source: ["work_formats", "exclude_agencies", "limit"],
      by_code: ["titles_include", "titles_exclude", "countries", "company_size", "years_of_experience", "languages", "posted_within_days", "companies_exclude"],
      not_applied: null,
    },
  });

  // Nothing but a title: no filter is made up. The actor gives 10 results at least, so code cuts them.
  assert.deepEqual(actorInput(request({ limit: 3 }), NOW), {
    input: { timeRange: "6m", limit: 10, descriptionType: "html", titleSearch: ["Engineer"] },
    results: 10,
    filterUse: { by_source: null, by_code: ["titles_include", "limit"], not_applied: null },
  });
  const spelled = actorInput(request({ titles_include: ["Full-Stack Engineer, AI", "Data Engineer"], titles_exclude: ["Frontend"] }), NOW).input;
  assert.deepEqual(spelled.titleSearch, ["Full-Stack Engineer, AI", "FullStack Engineer, AI", "Full Stack Engineer, AI", "Data Engineer"]);
  assert.deepEqual(spelled.titleExclusionSearch, ["Frontend", "Front end", "Front-end"]);
  const period = (days: number | null, since: string | null): unknown[] => {
    const { timeRange, datePostedAfter } = actorInput({ filters: searchFilters({ posted_within_days: days }), since }, NOW).input;
    return [timeRange, datePostedAfter];
  };
  assert.deepEqual(period(30, "2026-12-18T23:00:00Z"), ["7d", "2026-12-17"]);
  assert.deepEqual(period(1, "2026-12-01T00:00:00Z"), ["7d", "2026-12-18"]);
  assert.deepEqual(period(7, null), ["6m", "2026-12-12"]);
  assert.deepEqual(actorInput(request({ languages: ["nb"] }), NOW).input.aiLanguageFilter, ["Norwegian"]);
  // A language or a country without a name is left to code alone.
  assert.equal(actorInput(request({ languages: ["en", "zq"] }), NOW).input.aiLanguageFilter, undefined);
  assert.throws(() => actorInput(request({ titles_include: ["!!!"] }), NOW), /no letters or digits/);
});

test("the maximum cost comes from the price that is valid for the account", () => {
  assert.equal(maxCost(actorPrice(ACTOR, "FREE", NOW), 300), 1.51);
  assert.equal(maxCost(actorPrice(ACTOR, "BRONZE", NOW), 300), 1.21);
  for (const tier of [null, "PLATINUM"]) assert.equal(maxCost(actorPrice(ACTOR, tier, NOW), 300), 1.51);
  for (const actor of [{}, { pricingInfos: [{ pricingModel: "FREE" }] }]) assert.throws(() => actorPrice(actor, "FREE", NOW), /price .* could not be read/);
});

test("a run that does not fit into the budget is not started", async (t) => {
  const { source, paths } = await fakeApify(t, { used: 4.2 });
  await assert.rejects(source.plan(request({ limit: 300 })), /up to 1\.51 USD.*only 0\.80 USD.*4\.20 of 5\.00/);
  assert.equal((await source.plan(request({ limit: 100 }))).max_cost_usd, 0.51);
  // The budget was used after the plan was made.
  const { error, updates } = await collectAll(source, request(), { ...PLAN, max_cost_usd: 1.51 });
  assert.match(error!.message, /Nothing was started/);
  assert.deepEqual([updates, paths("POST")], [[], []]);
  assert.equal((await source.plan(request({ limit: 60 }))).max_results, 60);
  await assert.rejects(createApifySource({ token: null }).plan(request()), /APIFY_TOKEN is not set/);
});

test("a record becomes a posting", () => {
  const full = record(42, {
    org_linkedin_website: "https://acorn.example",
    org_linkedin_size: "1,001-5,000 employees",
    org_linkedin_industry: "Software",
    org_linkedin_recruitment_agency_derived: false,
    description_text: "not used",
    locations_normalized: ["Munich, Bavaria, Germany"],
    locations_normalized_structured: [{ locality: "Munich", country_code: "DE" }],
    locations_derived: ["Munich, Brandenburg, Germany"],
    ai_job_language: "English",
    ai_work_arrangement: "Remote OK",
    seniority: "Kadra średniego szczebla",
    ai_experience_level: "5-10",
    salary: { currency: "EUR", value: { minValue: 70000, maxValue: 90000, unitText: "YEAR" } },
    ai_key_skills: ["TypeScript"],
    date_posted: "2026-12-19T07:00:41",
    date_valid_through: "2027-06-19T07:00:41",
    recruiter_name: "Nobody Invented",
  });
  assert.deepEqual(postingOf(full), {
    source_id: "42",
    url: "https://jobs.example/42",
    title: "Engineer",
    company: { name: "Acorn", website: "https://acorn.example", size: { min: 1001, max: 5000 }, industry: "Software", is_agency: false },
    text: { format: "html", value: "<p>We need TypeScript.</p>" },
    locations: [{ text: "Munich, Bavaria, Germany", city: "Munich", country: "DE" }],
    language: "en",
    work_format: "remote",
    seniority: "Mid-Senior level",
    years_of_experience: { min: 5, max: 10 },
    salary: { min: 70000, max: 90000, currency: "EUR", period: "year" },
    skills: ["TypeScript"],
    published_on: "2026-12-19",
    expires_on: "2027-06-19",
  });

  const rough = postingOf(
    record(1, { description_html: null, description_text: "Text", org_linkedin_size: "10,001+ employees", seniority: "Berufserfahren", ai_salary_min_value: 5, ai_salary_currency: "EUR", locations: [{ address: { addressLocality: "Porto", addressCountry: "PT" } }] }),
  )!;
  assert.deepEqual(rough.text, { format: "text", value: "Text" });
  assert.deepEqual(rough.company.size, { min: 10001, max: null });
  assert.deepEqual([rough.seniority, rough.salary, rough.work_format, rough.language, rough.company.is_agency], [null, null, null, null, null]);
  assert.deepEqual(rough.locations, [{ text: "Porto, PT", city: "Porto", country: "PT" }]);
  assert.equal(postingOf(record(1, { seniority: "Not Applicable" }))!.seniority, null);
  for (const broken of [null, "text", {}, record(1, { title: " " }), record(1, { description_html: null }), record(1, { linkedin_id: null })]) assert.equal(postingOf(broken), null);
});

test("a run is started once and read in pages", async (t) => {
  const items = Array.from({ length: 205 }, (_, i) => record(i + 1));
  items[204] = { title: "No id" };
  const { source, requests, paths } = await fakeApify(t, { items, statuses: ["RUNNING", "RUNNING", "SUCCEEDED"] });
  const asked = request({ limit: 300 });
  const plan = await source.plan(asked);
  const { pages, updates, error } = await collectAll(source, asked, plan);
  assert.equal(error, null);
  assert.deepEqual(pages.map(({ ids, skipped }) => [ids.length, skipped]), [[100, 0], [100, 0], [4, 1]]);
  assert.deepEqual(updates, [{ source_run_id: "Run1" }, { cost_usd: 1.035 }]);

  assert.deepEqual(paths("POST"), [START]);
  const start = requests.find(({ method }) => method === "POST")!;
  assert.equal(start.url.searchParams.get("maxTotalChargeUsd"), "1.51");
  assert.deepEqual(start.body, actorInput(asked, NOW).input);
  const fields = requests.find(({ url }) => url.pathname.endsWith("/items"))!.url.searchParams.get("fields")!;
  assert.ok(fields.includes("linkedin_id") && !/recruiter|hiring|email/.test(fields));
  assert.ok(requests.every(({ url, authorization }) => url.origin === "https://api.apify.com" && !url.href.includes(TOKEN) && authorization === `Bearer ${TOKEN}`));
});

test("the cost is never less than the results cost", async (t) => {
  const items = Array.from({ length: 10 }, (_, i) => record(i + 1));
  const costOf = async (change: Partial<State>) => (await collectAll((await fakeApify(t, { items, ...change })).source, request(), PLAN)).updates.at(-1)!;
  assert.deepEqual(await costOf({ lateCosts: 5 }), { cost_usd: 0.06 });
  const never = await costOf({ lateCosts: Infinity });
  assert.equal(never.cost_usd, 0.06);
  assert.match(never.warning!, /has not counted.*calculated/);
  // Without a price nothing lower than the maximum is certain.
  const unknown = await costOf({ lateCosts: Infinity, answer: ({ method, url }) => (method === "GET" && url.pathname.includes("/acts/") ? { json: {}, status: 404 } : null) });
  assert.equal(unknown.cost_usd, PLAN.max_cost_usd);
  assert.match(unknown.warning!, /could not be read/);
});

test("a run is continued without a new paid run", async (t) => {
  for (const [status, message] of [["SUCCEEDED", null], ["FAILED", /ended as FAILED: out of memory/], ["ABORTED", /ended as ABORTED/], ["TIMED-OUT", /ended as TIMED-OUT/]] as const) {
    const { source, paths } = await fakeApify(t, { statuses: status === "SUCCEEDED" ? ["RUNNING", status] : [status] });
    const { pages, error, updates } = await collectAll(source, request(), PLAN, { source_run_id: "Run1" });
    assert.deepEqual(pages, [{ ids: ["1"], skipped: 0 }]);
    assert.deepEqual(updates, [{ cost_usd: 0.015 }]);
    if (message) assert.match(error!.message, message);
    else assert.equal(error, null);
    assert.deepEqual(paths("POST"), []);
  }
  const { source } = await fakeApify(t);
  assert.match((await collectAll(source, request(), PLAN, { source_run_id: "Old" })).error!.message, /HTTP 404, no actor-runs\/Old/);
});

test("an abort stops the run at Apify", async (t) => {
  const { source, paths } = await fakeApify(t, { statuses: ["RUNNING"] });
  const abort = new AbortController();
  const reason = new Error("The user stopped it");
  setTimeout(() => abort.abort(reason), 50);
  const { error, pages } = await collectAll(source, request(), PLAN, { signal: abort.signal });
  assert.equal(error, reason);
  assert.deepEqual([pages, paths("POST")], [[], [START, "actor-runs/Run1/abort"]]);

  // The run goes on at Apify although nobody knows its id.
  const other = await fakeApify(t);
  const report = (): void => {
    throw new Error("disk full");
  };
  assert.match((await collectAll(other.source, request(), PLAN, { report })).error!.message, /disk full/);
  assert.deepEqual(other.paths("POST"), [START, "actor-runs/Run1/abort"]);

  const lost = await fakeApify(t, { answer: ({ url }) => (url.pathname.endsWith("/abort") ? { json: {}, status: 403 } : null) });
  assert.match((await collectAll(lost.source, request(), PLAN, { report })).error!.message, /run Run1 .*disk full.*Run1 could not be aborted and may go on.*HTTP 403/);
});

test("a start is not repeated, reading is", async (t) => {
  const start = await fakeApify(t, { answer: ({ method }) => (method === "POST" ? { json: {}, status: 502 } : null) });
  assert.match((await collectAll(start.source, request(), PLAN)).error!.message, /HTTP 502.*may have started and cost money/);
  assert.equal(start.paths("POST").length, 1);

  const errorOf = async (change: Partial<State>): Promise<Error> => (await collectAll((await fakeApify(t, change)).source, request(), PLAN)).error!;
  const answers = (status: number) => ({ answer: ({ method }: Received) => (method === "POST" ? { json: {}, status } : null) });
  for (const refused of [{ used: 4.9 }, answers(402)]) assert.ok((await errorOf(refused)) instanceof NotStartedError);
  for (const uncertain of [answers(502), answers(408)]) assert.ok(!((await errorOf(uncertain)) instanceof NotStartedError));

  let failures = 0;
  const read = await fakeApify(t, { answer: ({ url }) => (/items|Run1/.test(url.pathname) && failures++ % 2 === 0 ? { send: (response) => void response.destroy() } : null) });
  const { error, pages } = await collectAll(read.source, request(), PLAN);
  assert.equal(error, null);
  assert.equal(pages.length, 1);
});

test("the token does not get out", async (t) => {
  const redirect = await fakeApify(t, { answer: () => ({ send: (response) => void response.writeHead(302, { location: "https://elsewhere.example/" }).end() }) });
  await assert.rejects(redirect.source.plan(request()), /redirect/);
  assert.ok(redirect.requests.every(({ url }) => url.host === "api.apify.com"));

  const denied = await fakeApify(t, { answer: () => ({ json: { error: { message: `Token ${TOKEN} is wrong` } }, status: 401 }) });
  await assert.rejects(denied.source.plan(request()), (error: Error) => {
    assert.match(error.message, /HTTP 401, Token \*\*\* is wrong. Check APIFY_TOKEN/);
    assert.ok(!JSON.stringify([error, error.stack, error.cause]).includes(TOKEN));
    return true;
  });
  await assert.rejects(createApifySource({ token: "two\nlines" }).plan(request()), (error: Error) => /not a token/.test(error.message) && !error.message.includes("two"));
});
