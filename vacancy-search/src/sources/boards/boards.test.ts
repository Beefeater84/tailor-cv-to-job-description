// The public job boards, against a local server that answers as Ashby, Greenhouse and Lever do.
// Cases:
// - a job of each system becomes a posting; a value that is not sure is null; a job that cannot be used is counted;
// - which filters are left to code and which cannot be applied;
// - boards are read in the order of the list, a few at once, in pages of 100, without a key;
// - a board that does not answer, is too large, too slow or has another form is a warning; all of them together are an error;
// - excluded companies are not asked; an abort ends the search;
// - `search-boards.json` adds boards and switches some off; a mistake in it is said before the run;
// - the country of an office and the place in the text; Norwegian has several codes;
// - the list of the module is in order.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { openIntake, postingFilter } from "../../collect/index.ts";
import { runCounts, searchFilters } from "../../collect/testing.ts";
import { listGroupFound } from "../../storage/index.ts";
import { emptyStore } from "../../storage/testing.ts";
import { objectOf } from "../json.ts";
import { collectAll, fakeApi } from "../testing.ts";
import type { Answer } from "../testing.ts";
import LIST from "./boards.json" with { type: "json" };
import { createBoardSource, createBoardSources } from "./index.ts";
import { BOARDS_FILE, SYSTEMS, boardKey, readBoards } from "./list.ts";
import type { System } from "./list.ts";
import { BOARD_SYSTEMS } from "./systems.ts";

const ashbyJob = (id: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  title: "Engineer",
  jobUrl: `https://jobs.example/${id}`,
  descriptionHtml: "<p>We need TypeScript.</p>",
  ...change,
});

/** A data root whose file leaves only these boards of Ashby. */
function onlyBoards(t: TestContext, ...names: string[]): string {
  const add = names.map((name) => ({ company: name, system: "ashby", board: name }));
  return dataRoot(t, { add, off: LIST.filter(({ system }) => system === "ashby").map((board) => boardKey(board as { system: System; board: string })) });
}

function dataRoot(t: TestContext, file?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "vacancy-search-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (file !== undefined) writeFileSync(join(root, BOARDS_FILE), typeof file === "string" ? file : JSON.stringify(file));
  return root;
}

const read = (system: System, job: unknown) => BOARD_SYSTEMS[system].postingOf(objectOf(job), "Acorn");
const request = { filters: searchFilters(), since: null };

test("a job of Ashby becomes a posting", () => {
  const job = ashbyJob("a-1", {
    location: "Berlin",
    address: { postalAddress: { addressLocality: "Berlin", addressCountry: "Germany" } },
    secondaryLocations: [
      { location: "Remote, EMEA", address: { postalAddress: { addressCountry: "Germany" } } },
      { location: "Harbour office", address: { postalAddress: { addressLocality: "Porto", addressCountry: "Portugal" } } },
    ],
    workplaceType: "OnSite",
    isRemote: true,
    compensation: {
      summaryComponents: [
        { compensationType: "EquityCashValue", interval: "1 YEAR", currencyCode: "USD", minValue: null, maxValue: null },
        { compensationType: "Salary", interval: "1 YEAR", currencyCode: "EUR", minValue: 70000, maxValue: 90000 },
      ],
    },
    publishedAt: "2026-12-10T16:33:17.148+00:00",
  });
  assert.deepEqual(read("ashby", job), {
    source_id: "a-1",
    url: "https://jobs.example/a-1",
    title: "Engineer",
    company: { name: "Acorn", website: null, size: null, industry: null, is_agency: null },
    text: { format: "html", value: "<p>We need TypeScript.</p>" },
    locations: [
      { text: "Berlin", city: "Berlin", country: null },
      { text: "Remote, EMEA", city: null, country: null },
      { text: "Harbour office", city: "Porto", country: "Portugal" },
    ],
    language: null,
    work_format: "on_site",
    seniority: null,
    years_of_experience: null,
    salary: { min: 70000, max: 90000, currency: "EUR", period: "year" },
    skills: null,
    published_on: "2026-12-10",
    expires_on: null,
  });
  const pay = { compensationType: "Salary", interval: "1 YEAR", currencyCode: "EUR", minValue: 1, maxValue: 2 };
  const other = read("ashby", ashbyJob("a-2", { descriptionHtml: "", descriptionPlain: "Text", isRemote: true, compensation: { summaryComponents: [pay, pay] } }))!;
  assert.deepEqual([other.text, other.work_format, other.salary, other.locations], [{ format: "text", value: "Text" }, "remote", null, null]);
  assert.equal(read("ashby", ashbyJob("a-3", { title: null })), null);
  assert.deepEqual(BOARD_SYSTEMS.ashby.jobsIn({ jobs: [ashbyJob("open"), ashbyJob("hidden", { isListed: false })] }), [ashbyJob("open")]);
});

test("a job of Greenhouse becomes a posting", () => {
  const posting = read("greenhouse", {
    id: 8327853,
    title: "Engineer",
    absolute_url: "https://jobs.example/8327853",
    location: { name: "Remote-Friendly; Austin, TX" },
    language: "en",
    first_published: "2026-10-27T12:08:27-04:00",
    updated_at: "2026-12-14T06:10:22-05:00",
    application_deadline: null,
    content: "&lt;p&gt;Know &quot;a &amp;lt; b&quot; &amp;amp; more&lt;/p&gt;",
  })!;
  assert.equal(posting.source_id, "8327853");
  assert.deepEqual(posting.text, { format: "html", value: '<p>Know "a &lt; b" &amp; more</p>' });
  assert.deepEqual(posting.locations, [{ text: "Remote-Friendly; Austin, TX", city: null, country: null }]);
  const passes = postingFilter(searchFilters({ countries: ["PT"] }), ["countries"], new Date());
  assert.equal(passes(posting), "countries");
  assert.deepEqual([posting.language, posting.published_on, posting.expires_on, posting.work_format], ["en", "2026-10-27", null, null]);
});

test("a job of Lever becomes a posting", () => {
  const posting = read("lever", {
    id: "l-1",
    text: "Engineer",
    hostedUrl: "https://jobs.example/l-1",
    description: "<p>About us</p>",
    lists: [{ text: "R&D <needs>", content: "\n<li>React</li>" }, { text: "", content: "<div>Plain</div>" }],
    additional: "<p>Apply</p>",
    categories: { location: "Harbour office", allLocations: ["Harbour office", "Second office"] },
    country: "PT",
    workplaceType: "unspecified",
    salaryRange: { min: 2000, max: 2500, currency: "EUR", interval: "per-month-salary" },
    createdAt: Date.parse("2026-12-10T10:00:00Z"),
  })!;
  assert.equal(posting.text.value, "<p>About us</p>\n<h3>R&amp;D &lt;needs></h3><ul>\n<li>React</li></ul>\n<div>Plain</div>\n<p>Apply</p>");
  assert.deepEqual(posting.locations?.map(({ country }) => country), ["PT", null]);
  assert.deepEqual([posting.work_format, posting.published_on], [null, "2026-12-10"]);
  assert.deepEqual(posting.salary, { min: 2000, max: 2500, currency: "EUR", period: "month" });
});

test("filters are left to code, or not applied without data", async (t) => {
  const filters = searchFilters({ work_formats: ["remote"], languages: ["en"], company_size: { min: 1, max: 50 }, exclude_agencies: true });
  const plans = await Promise.all(createBoardSources({ dataRoot: dataRoot(t) }).map(async (source) => [source.name, await source.plan({ filters, since: null })]));
  const plan = (known: string, ...missing: string[]) => ({ filter_use: { by_source: null, by_code: ["titles_include", known, "limit"], not_applied: missing }, max_cost_usd: 0, max_results: null });
  assert.deepEqual(plans, [
    ["ashby", plan("work_formats", "company_size", "languages", "exclude_agencies")],
    ["greenhouse", plan("languages", "work_formats", "company_size", "exclude_agencies")],
    ["lever", plan("work_formats", "company_size", "languages", "exclude_agencies")],
  ]);
});

test("boards are read in the order of the list and stored", async (t) => {
  const many = Array.from({ length: 130 }, (_, i) => ashbyJob(`many-${i}`, { title: i === 120 ? "Engineer" : "Cook" }));
  const boards: Record<string, unknown[]> = { slow: many, birch: [ashbyJob("birch", { descriptionHtml: "<ul><li>React</li></ul>" }), {}], empty: [] };
  const { fetch, requests } = await fakeApi(t, ({ url }) => {
    const jobs = boards[url.pathname.split("/").at(-1)!];
    if (jobs !== many) return { json: { jobs } };
    return { send: (response) => void setTimeout(() => response.end(JSON.stringify({ jobs })), 50) };
  });
  const source = createBoardSource("ashby", { dataRoot: onlyBoards(t, "slow", "birch", "empty"), fetch });
  const plan = await source.plan(request);
  const { pages, updates, error } = await collectAll(source, request, plan);
  assert.equal(error, null);
  assert.deepEqual(pages.map(({ ids, skipped }) => [ids[0], ids.length, skipped]), [["many-0", 100, 0], ["many-100", 30, 0], ["birch", 1, 1]]);
  assert.deepEqual(updates, [{ cost_usd: 0 }]);
  assert.ok(requests.every(({ url, authorization, userAgent }) => url.host === "api.ashbyhq.com" && authorization === undefined && userAgent === "vacancy-search/0.1"));

  const store = emptyStore(t);
  const intake = openIntake(store, { source: source.name, groupId: "group-a", runId: "run-1", filters: request.filters, filterUse: plan.filter_use, startedAt: "2026-12-20T09:00:00.000Z" });
  let counts;
  for await (const page of source.collect({ ...request, plan, source_run_id: null, report: () => {}, signal: new AbortController().signal })) counts = intake.add(page).counts;
  assert.deepEqual(counts, runCounts({ received: 132, new: 2, added: 2, dropped: 129, skipped: 1 }));
  assert.deepEqual(listGroupFound(store, "group-a").map(({ vacancy }) => vacancy.description).sort(), ["- React", "We need TypeScript."]);
});

test("a board that cannot be read does not stop the others", async (t) => {
  const answers: Record<string, Answer> = {
    missing: { json: {}, status: 404 },
    broken: { json: {}, status: 500 },
    form: { json: { error: "x" } },
    large: { json: { jobs: ["x".repeat(20_000)] } },
    silent: { send: () => {} },
    page: { send: (response) => void response.end("<html>") },
    good: { json: { jobs: [ashbyJob("good")] } },
  };
  const { fetch, requests } = await fakeApi(t, ({ url }) => answers[url.pathname.split("/").at(-1)!]!);
  const options = { fetch, pauseMs: 1, timeoutMs: 300, maxBytes: 10_000 };
  const source = createBoardSource("ashby", { dataRoot: onlyBoards(t, ...Object.keys(answers)), ...options });
  const plan = await source.plan(request);
  const { pages, updates, error } = await collectAll(source, request, plan);
  assert.equal(error, null);
  assert.deepEqual(pages, [{ ids: ["good"], skipped: 0 }]);
  const warnings = updates.flatMap(({ warning }) => warning ?? []);
  const expected = [/missing.*no such board/, /broken.*HTTP 500/, /form.*no list of jobs/, /large.*larger than/, /silent.*no answer within 0\.3 seconds/, /page.*not JSON/];
  assert.equal(warnings.length, expected.length);
  expected.forEach((pattern, i) => assert.match(warnings[i]!, pattern));
  const times = (name: string): number => requests.filter(({ url }) => url.pathname.endsWith(name)).length;
  assert.deepEqual([times("missing"), times("broken")], [1, 2]);

  const alone = createBoardSource("ashby", { dataRoot: onlyBoards(t, "missing"), ...options });
  assert.match((await collectAll(alone, request, plan)).error!.message, /None of the 1 boards of ashby/);
});

test("excluded companies are not asked, and an abort ends the search", async (t) => {
  const { fetch, requests } = await fakeApi(t, ({ url }) => (url.pathname.endsWith("birch") ? { json: { jobs: [ashbyJob("birch")] } } : { send: () => {} }));
  const filters = searchFilters({ companies_exclude: ["Acorn GmbH"] });
  const abort = new AbortController();
  const reason = new Error("The user stopped it");
  setTimeout(() => abort.abort(reason), 100);
  const source = createBoardSource("ashby", { dataRoot: onlyBoards(t, "acorn", "birch", "silent"), fetch });
  const { pages, error } = await collectAll(source, { filters, since: null }, await source.plan(request), { signal: abort.signal });
  assert.equal(error, reason);
  assert.deepEqual(pages, [{ ids: ["birch"], skipped: 0 }]);
  assert.ok(!requests.some(({ url }) => url.pathname.endsWith("acorn")));
});

test("the file of the user changes the list", async (t) => {
  const { board, company } = LIST.find(({ system }) => system === "lever")!;
  const count = readBoards("lever", dataRoot(t)).boards.length;
  const root = dataRoot(t, { add: [{ company: "Acorn", system: "lever", board: "acorn" }], off: [`lever/${board.toUpperCase()}`, "lever/typo", "ashby/typo"] });
  const { boards, unknownOff } = readBoards("lever", root);
  assert.deepEqual([boards.length, boards.at(-1)!.company, unknownOff], [count, "Acorn", ["lever/typo"]]);
  assert.ok(!boards.some((other) => other.company === company));
  assert.equal(readBoards("lever", dataRoot(t, { add: [{ company: "Better name", system: "lever", board }] })).boards.length, count);

  const wrong: [unknown, RegExp][] = [
    ["{", /is not JSON/],
    [[], /must be an object/],
    [{ added: [] }, /unknown key "added"/],
    [{ add: {} }, /must be lists/],
    [{ add: [{ company: "Acorn", system: "workday", board: "acorn" }] }, /"add", item 1/],
    [{ add: [{ company: "Acorn", system: "lever", board: "../x" }] }, /"add", item 1/],
    [{ off: ["acorn"] }, /"off", item 1/],
  ];
  for (const [file, message] of wrong) await assert.rejects(createBoardSource("lever", { dataRoot: dataRoot(t, file) }).plan(request), message);
});

test("the list of the module is in order", () => {
  assert.ok(LIST.every(({ company, system, board }) => company.trim() && board.trim() && SYSTEMS.some((name) => name === system)));
  assert.equal(new Set(LIST.map((board) => boardKey(board as { system: System; board: string }))).size, LIST.length);
});

test("a place and the country of the office", () => {
  const passes = (location: string, addressCountry: string | null, wanted: string): boolean => {
    const job = ashbyJob("a", { location, address: { postalAddress: { addressCountry } } });
    return postingFilter(searchFilters({ countries: [wanted] }), ["countries"], new Date())(read("ashby", job)!) === null;
  };
  assert.ok(passes("Santiago", "Spain", "ES") && passes("Santiago", "Spain", "CL") && !passes("Santiago", "Spain", "PT"));
  assert.ok(passes("Porto Alegre", "Brazil", "BR") && !passes("Porto Alegre", "Brazil", "PT"));
  assert.ok(passes("Remote (ET)", "USA", "US") && !passes("Remote (ET)", "USA", "ET"));
  assert.ok(!passes("Remote (EST/PT)", "United States", "PT") && !passes("Bergen op Zoom", "Netherlands", "NO"));
  assert.ok(passes("Remote, EMEA", "Germany", "PT") && !passes("Remote, EMEA", "United States", "US"));
  assert.ok(passes("Berlin or Paris", "Germany", "FR"));
});

test("the ways to write Norwegian are one language", () => {
  const passes = (language: string, wanted: string): boolean => postingFilter(searchFilters({ languages: [wanted] }), ["languages"], new Date())({ ...read("ashby", ashbyJob("a"))!, language }) === null;
  for (const language of ["nb", "nn", "no"]) assert.ok(passes(language, "no") && passes(language, "nb") && !passes(language, "da"));
});
