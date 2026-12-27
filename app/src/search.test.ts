// The search of a group over HTTP. The search program runs in this process with sources that ask nobody; the last tests
// start the real one, offline.
// Cases:
// - filters are saved, and refused with every violation; without them nothing starts;
// - free sources: cost, start, follow, the found list, one text, hide and show;
// - take: into the group and marked; twice, at once, partly unknown, after a crash in between; removed from the group is new again;
// - a stored vacancy with the same address is kept, whichever posting has it; one in the group already is shown as taken;
// - a paid source needs the accepted sum, also in a direct request; a price that has risen starts nothing; a double click is refused;
// - a price is good only for the filters and the last run it was shown for; a search that was started before a restart of
//   the server and is still asking for its price does not pay after the next one;
// - a run that broke off stands in the way of a new paid one, and is continued without a new sum;
// - a search that cannot start leaves its message;
// - deleting needs the name and no search going on; the runs stay; a new group with the id starts empty;
// - results that are paid for and not read are lost only when that is accepted, also with a broken group;
// - a group that other programs delete and make again has nothing of the earlier one;
// - every change needs the right Origin; the real program: arguments, an early failure, a result.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { addToGroup, addVacancy, createGroup, deleteGroup, readGroup, readVacancy, removeFromGroup } from "../../tailor-cv/src/storage/index.ts";
import type { Loose } from "../../tailor-cv/src/testing/index.ts";
import { listRuns, openStore, setMark } from "../../vacancy-search/src/storage/index.ts";
import { BILLING, MAPS, collected, fakeSource, freeSource, main, paidSource } from "../../vacancy-search/src/testing/index.ts";
import type { FakeSource } from "../../vacancy-search/src/testing/index.ts";
import { searchProgram } from "./search-program.ts";
import type { Ended, SearchProgram } from "./search-program.ts";
import { emptyRoot, openPage } from "./testing.ts";
import type { Page } from "./testing.ts";

const FILTERS = { titles_include: ["Engineer"], limit: 50 };
const billing = collected("1", { title: "Billing Engineer", text: { format: "text", value: BILLING }, published_on: "2026-12-01", locations: [{ text: "Porto", city: "Porto", country: "PT" }] });
const map = collected("2", { title: "Map Engineer", text: { format: "text", value: MAPS } });

/** The commands of the search with these sources; the other known ones find nothing. */
function fakeProgram(root: string, given: FakeSource[]): SearchProgram & { calls: string[][] } {
  const calls: string[][] = [];
  const sources = ["ashby", "greenhouse", "lever"].map((name) => given.find((source) => source.name === name) ?? freeSource(name));
  sources.unshift(given.find(({ name }) => name === "linkedin") ?? paidSource("linkedin", 1.5));
  const run = async (args: string[]): Promise<Ended> => {
    calls.push(args);
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--data", root], { out: (line) => void out.push(line), err: (line) => void err.push(line), sources: () => sources, signal: new AbortController().signal });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  return { calls, start: run, ask: run };
}

async function setUp(t: TestContext, ...sources: FakeSource[]) {
  const root = emptyRoot(t);
  const program = fakeProgram(root, sources);
  const page = await openPage(t, root, { program });
  assert.equal((await page.post("api/groups", { name: "Group A" })).body.id, "group-a");
  await page.post("api/groups/group-a/filters", FILTERS);
  return { root, program, page, ended: () => ended(page) };
}

const state = (page: Page, group = "group-a"): Promise<Loose> => page.get(`api/groups/${group}/search`);

/** The start of a paid search with the price of the moment. */
async function payment(page: Page, max_cost_usd: number): Promise<Loose> {
  const { sources } = await state(page);
  return { sources: ["linkedin"], max_cost_usd, basis: { linkedin: sources.find(({ name }: Loose) => name === "linkedin").basis } };
}

/** The state of the group when no search of this server works any more. */
async function ended(page: Page): Promise<Loose> {
  for (;;) {
    const view = await state(page);
    if (view.starts.every((start: Loose) => start.state === "ended")) return view;
    await sleep(5);
  }
}

test("filters are saved and checked", async (t) => {
  const { page, program } = await setUp(t);
  const { filters } = await state(page);
  assert.deepEqual([filters.titles_include, filters.countries, filters.limit], [["Engineer"], null, 50]);
  const wrong = await page.post("api/groups/group-a/filters", { titles_include: [], limit: 0, country: "PT" });
  assert.equal(wrong.code, 400);
  assert.ok(wrong.body.violations.length >= 3 && wrong.body.error);
  assert.deepEqual((await state(page)).filters, filters);

  await page.post("api/groups", { name: "Group B" });
  assert.equal((await state(page, "group-b")).filters, null);
  for (const action of ["search/start", "search/cost"]) assert.equal((await page.post(`api/groups/group-b/${action}`, {})).code, 409, action);
  for (const action of ["filters", "search/start", "search/cost", "search/continue", "found/take", "found/hide", "delete"]) {
    assert.equal((await page.post(`api/groups/nobody/${action}`, { ids: ["x"], name: "x" })).code, 404, action);
  }
  for (const path of ["api/groups/nobody/search", "api/groups/nobody/found"]) assert.equal((await fetch(page.url + path)).status, 404);
  assert.equal(program.calls.length, 0);
  const countries = await page.get("api/countries");
  assert.deepEqual(countries.find(({ code }: Loose) => code === "PT"), { code: "PT", name: "Portugal" });
});

test("a search of the free sources, followed and looked at", async (t) => {
  let go = (): void => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  const ashby = fakeSource("ashby", 0, async function* ({ report }) {
    await report({ cost_usd: 0 });
    yield { postings: [billing], skipped: 0 };
    await gate;
    yield { postings: [map], skipped: 0 };
  });
  const { page, program, ended } = await setUp(t, ashby);
  const { sources } = (await page.post("api/groups/group-a/search/cost", {})).body;
  assert.deepEqual(sources.map(({ source, is_paid, max_cost_usd }: Loose) => [source, is_paid, max_cost_usd]), [["linkedin", true, 1.5], ["ashby", false, 0], ["greenhouse", false, 0], ["lever", false, 0]]);
  const started = await page.post("api/groups/group-a/search/start", {});
  assert.deepEqual([started.code, started.body.start.state, started.body.start.sources], [200, "working", ["ashby", "greenhouse", "lever"]]);
  assert.deepEqual(program.calls[1], ["search:run", "group-a", "--json", "--source", "ashby", "--source", "greenhouse", "--source", "lever"]);

  let view = await state(page);
  while (view.found.new === 0) view = await state(page);
  const run = view.runs.find(({ source }: Loose) => source === "ashby");
  assert.deepEqual([run.status, run.counts.received, view.found.new], ["running", 1, 1]);
  assert.equal(view.sources.find(({ name }: Loose) => name === "ashby").obstacle.refusal, "going_on");
  assert.equal((await page.post("api/groups/group-a/search/start", { sources: ["ashby"] })).code, 409);
  assert.equal((await page.post("api/groups/group-a/search/continue", { run_id: run.id })).code, 409);
  assert.equal((await page.post("api/groups/group-a/delete", { name: "Group A" })).code, 409);
  go();
  const over = await ended();
  assert.deepEqual([over.found.new, over.starts.length, over.starts[0].results.map(({ outcome }: Loose) => outcome)], [2, 1, ["succeeded", "succeeded", "succeeded"]]);
  assert.notEqual(over.found.version, view.found.version);
  assert.equal((await state(page)).found.version, over.found.version);

  const list = await page.get("api/groups/group-a/found");
  const entry = list.find(({ title }: Loose) => title === "Billing Engineer");
  assert.deepEqual([list.length, entry.company, entry.places, entry.published_on, entry.url, entry.description], [2, "Acorn", ["Porto"], "2026-12-01", "https://jobs.example/1", undefined]);
  const details = await page.get(`api/groups/group-a/found/${entry.id}`);
  assert.match(details.description, /invoices, refunds/);
  assert.equal((await fetch(`${page.url}api/groups/group-a/found/nothing`)).status, 404);

  assert.equal((await page.post("api/groups/group-a/found/hide", { ids: [entry.id, "nothing"] })).code, 404);
  assert.equal((await state(page)).found.hidden, 0);
  await page.post("api/groups/group-a/found/hide", { ids: [entry.id] });
  assert.deepEqual((await page.get("api/groups/group-a/found?mark=hidden")).map(({ id }: Loose) => id), [entry.id]);
  await page.post("api/groups/group-a/found/show", { ids: [entry.id] });
  assert.equal((await state(page)).found.new, 2);
  assert.equal((await fetch(`${page.url}api/groups/group-a/found?mark=seen`)).status, 400);
});

test("take vacancies into the group", async (t) => {
  const { root, page, ended } = await setUp(t, freeSource("ashby", { postings: [billing, map], skipped: 0 }));
  await page.post("api/groups/group-a/search/start", { sources: ["ashby"] });
  await ended();
  const all = (await page.get("api/groups/group-a/found")).map(({ id }: Loose) => id) as string[];
  const [first, second] = all as [string, string];
  const take = (...ids: string[]) => page.post("api/groups/group-a/found/take", { ids });
  const inGroup = (): string[] => readGroup(root, "group-a")?.vacancy_ids ?? [];

  const answers = await Promise.all([take(first), take(first, first), take(first)]);
  const vacancyId = answers[0].body.taken[0].vacancy_id as string;
  for (const [i, { code, body }] of answers.entries()) assert.deepEqual([code, body], [200, { taken: [{ id: first, vacancy_id: vacancyId, added: i === 0 }], failed: [] }]);
  assert.deepEqual(inGroup(), [vacancyId]);
  assert.equal(readVacancy(root, vacancyId)?.extracted_by, "api");
  assert.equal((await page.post("api/groups/group-a/found/hide", { ids: [first] })).code, 409);

  const mixed = await take("nothing", second);
  assert.deepEqual([mixed.body.taken.length, mixed.body.failed.map(({ id }: Loose) => id), inGroup().length], [1, ["nothing"], 2]);
  assert.deepEqual((await state(page)).found.taken, 2);

  // Out of the group by the page, and by another program.
  await page.post("api/groups/group-a/remove", { ids: [vacancyId] });
  assert.deepEqual((await page.get("api/groups/group-a/found?mark=new")).map(({ id, vacancy_id }: Loose) => [id, vacancy_id]), [[first, null]]);
  removeFromGroup(root, "group-a", inGroup());
  assert.equal((await state(page)).found.new, 2);

  // A crash after the mark and before the group: the vacancy is still new, and can be taken.
  const store = openStore(root);
  setMark(store, "group-a", { found_vacancy_id: second, mark: "taken", vacancy_id: "never-added" });
  store.close();
  assert.equal((await state(page)).found.new, 2);
  assert.deepEqual((await take(...all)).body.failed, []);
  assert.deepEqual([(await state(page)).found.taken, inGroup().length], [2, 2]);
});

test("a stored vacancy is kept", async (t) => {
  const porto = collected("3", { title: "Billing Engineer", text: billing.text, locations: [{ text: "Braga", city: "Braga", country: "PT" }] });
  const { root, page, ended } = await setUp(t, freeSource("ashby", { postings: [billing, porto, map], skipped: 0 }));
  const read = (url: string, title: string) =>
    addVacancy(root, { schema_version: "1.0", source_url: url, site: "jobs.example", extracted_by: "rule", fetched_at: "2026-12-01T09:00:00Z", title, company: "Acorn", hiring_manager: "Ada Oak", company_description: null, tags: null, description: "The full text of the page." }).id;
  // The second posting of the billing vacancy, and the only one of the other.
  const [first, second] = [read("https://jobs.example/3", "Billing Engineer"), read("https://jobs.example/2", "Map Engineer")];
  createGroup(root, "Group B");
  addToGroup(root, "group-b", [first, second]);
  addToGroup(root, "group-a", [first]);
  await page.post("api/groups/group-a/search/start", { sources: ["ashby"] });
  await ended();
  const list = async (): Promise<Loose[]> => (await page.get("api/groups/group-a/found")).map(({ title, mark, vacancy_id }: Loose) => [title, mark, vacancy_id]).sort();
  assert.deepEqual(await list(), [["Billing Engineer", "taken", first], ["Map Engineer", "new", null]]);
  const [billingId, mapId] = (await page.get("api/groups/group-a/found")).sort((a: Loose, b: Loose) => a.title.localeCompare(b.title)).map(({ id }: Loose) => id) as string[];

  const take = async (id?: string) => (await page.post("api/groups/group-a/found/take", { ids: [id] })).body.taken[0];
  assert.deepEqual(await take(billingId), { id: billingId, vacancy_id: first, added: false });
  assert.deepEqual(await take(mapId), { id: mapId, vacancy_id: second, added: true });
  for (const id of [first, second]) assert.deepEqual([readVacancy(root, id)?.hiring_manager, readVacancy(root, id)?.extracted_by], ["Ada Oak", "rule"]);
  assert.deepEqual([(await state(page)).found.taken, readGroup(root, "group-a")?.vacancy_ids], [2, [first, second]]);
  // Out of the group and back: the same copy.
  await page.post("api/groups/group-a/remove", { ids: [first] });
  assert.deepEqual((await list())[0], ["Billing Engineer", "new", null]);
  assert.deepEqual(await take(billingId), { id: billingId, vacancy_id: first, added: true });
});

test("a paid source needs the accepted sum", async (t) => {
  let price = 1.504;
  const linkedin = paidSource("linkedin", 1.504, { postings: [billing], skipped: 0 });
  const plan = linkedin.plan.bind(linkedin);
  linkedin.plan = async (request) => ({ ...(await plan(request)), max_cost_usd: price });
  const { page, program, ended } = await setUp(t, linkedin);
  const start = (body: unknown) => page.post("api/groups/group-a/search/start", body);
  for (const body of [
    { sources: ["linkedin"] },
    { sources: ["linkedin", "ashby"], max_cost_usd: null },
    { sources: ["linkedin"], max_cost_usd: 0 },
    { sources: ["linkedin"], max_cost_usd: -1 },
    { sources: ["linkedin"], max_cost_usd: 1.505 },
    { sources: ["linkedin"], max_cost_usd: 1e30 },
    { sources: ["linkedin"], max_cost_usd: "2" },
    { sources: ["ashby"], max_cost_usd: 2 },
    { sources: ["linkedin --max-cost 9"], max_cost_usd: 2 },
    { sources: "linkedin", max_cost_usd: 2 },
    { sources: [], max_cost_usd: 2 },
    { sources: ["linkedin"], max_cost_usd: 2, leave_unfinished: "yes" },
    { sources: ["linkedin"], max_cost_usd: 2 },
    { sources: ["linkedin"], max_cost_usd: 2, basis: { linkedin: "--full" } },
  ]) {
    assert.equal((await start(body)).code, 400, JSON.stringify(body));
  }
  assert.equal(program.calls.length, 0);

  const { sources } = (await page.post("api/groups/group-a/search/cost", {})).body;
  const accepted = sources[0].max_cost_usd as number;
  const paying = { sources: ["linkedin"], max_cost_usd: accepted, basis: { linkedin: sources[0].basis as string } };
  assert.deepEqual(await payment(page, accepted), paying);
  assert.equal(accepted, 1.51);
  price = 1.6;
  assert.equal((await start(paying)).code, 200);
  const refused = (await ended()).starts[0].results[0];
  assert.deepEqual([refused.outcome, refused.refusal, refused.run_id, linkedin.asked.length], ["not_started", "too_expensive", null, 0]);

  price = 1.504;
  // The first one must still work when the second click comes.
  let go = (): void => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  const { start: run } = program;
  program.start = (args) => gate.then(() => run(args));
  const both = await Promise.all([start(paying), start(paying)]);
  go();
  assert.deepEqual(both.map(({ code }) => code).sort(), [200, 409]);
  assert.deepEqual(program.calls.at(-1), ["search:run", "group-a", "--json", "--source", "linkedin", "--max-cost", "1.51", "--basis", `linkedin:${paying.basis.linkedin}`]);
  const { runs } = await ended();
  assert.deepEqual([runs.length, runs[0].status, runs[0].cost_usd, linkedin.asked.length], [1, "succeeded", 0.752, 1]);
});

test("a price is good for one state of the search", async (t) => {
  const linkedin = paidSource("linkedin", 1, { postings: [billing], skipped: 0 });
  const { root, page, program } = await setUp(t, linkedin);
  const start = (body: unknown) => page.post("api/groups/group-a/search/start", body);
  // Two tabs with the same price: the second pays when the search of the first is over.
  const shown = await payment(page, 1);
  assert.equal((await start(shown)).code, 200);
  await ended(page);
  const second = await start(shown);
  assert.equal(second.code, 409);
  assert.match(second.body.error, /Nothing was started or paid/);

  // Another tab saves other filters.
  const before = await payment(page, 1);
  await page.post("api/groups/group-a/filters", { ...FILTERS, limit: 40 });
  assert.equal((await start(before)).code, 409);
  await page.post("api/groups/group-a/filters", FILTERS);
  assert.deepEqual(await payment(page, 1), before);
  assert.equal(linkedin.asked.length, 1);

  // This server ends while its search asks for the price. The next one knows nothing of it, and pays.
  let go = (): void => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  const plan = linkedin.plan.bind(linkedin);
  let isFirst = true;
  linkedin.plan = async (request) => {
    if (isFirst) {
      isFirst = false;
      await gate;
    }
    return plan(request);
  };
  await start(before);
  const next = await openPage(t, root, { program });
  assert.equal((await next.post("api/groups/group-a/search/start", before)).code, 200);
  await ended(next);
  go();
  const [result] = (await ended(page)).starts[0].results;
  assert.deepEqual([result.outcome, result.refusal, linkedin.asked.length], ["not_started", "outdated_price", 2]);
});

test("a paid run that broke off is continued without a new sum", async (t) => {
  let isDown = true;
  const linkedin = fakeSource("linkedin", 1, async function* ({ source_run_id, report }) {
    if (source_run_id === null) await report({ source_run_id: "remote-1" });
    if (isDown) throw new Error("No connection");
    yield { postings: [billing], skipped: 0 };
    await report({ cost_usd: 0.4 });
  });
  const { page, program, ended } = await setUp(t, linkedin);
  const start = async (more = {}) => page.post("api/groups/group-a/search/start", { ...(await payment(page, 1)), ...more });
  await start();
  const broken = await ended();
  assert.deepEqual([broken.runs[0].status, broken.runs[0].error, broken.runs[0].can_continue], ["failed", "No connection", true]);
  assert.deepEqual([broken.sources[0].obstacle.refusal, broken.sources[0].obstacle.run_id], ["unread_results", broken.runs[0].id]);
  await start();
  assert.deepEqual([(await ended()).starts[0].results[0].refusal, linkedin.asked.length], ["unread_results", 1]);

  isDown = false;
  assert.equal((await page.post("api/groups/group-a/search/continue", { run_id: "--full" })).code, 404);
  assert.equal((await page.post("api/groups/group-a/search/continue", { run_id: broken.runs[0].id })).code, 200);
  const over = await ended();
  assert.deepEqual([over.starts[0].action, over.runs.length, over.runs[0].status, over.runs[0].cost_usd, over.found.new, over.sources[0].obstacle], ["continue", 1, "succeeded", 0.4, 1, null]);
  assert.deepEqual(program.calls.at(-1), ["search:continue", broken.runs[0].id, "--json"]);
});

test("a search that cannot start leaves its message", async (t) => {
  const { page, program, ended } = await setUp(t);
  const answers: (() => Promise<Ended>)[] = [
    () => Promise.resolve({ code: 1, out: "", err: "The database is of a newer version\n" }),
    () => Promise.resolve({ code: null, out: "", err: "" }),
    () => Promise.reject(new Error("spawn node ENOENT")),
  ];
  const messages: string[] = [];
  for (const answer of answers) {
    program.start = answer;
    await page.post("api/groups/group-a/search/start", {});
    const { starts } = await ended();
    assert.deepEqual([starts.length, starts[0].results], [1, null]);
    messages.push(starts[0].message);
  }
  assert.deepEqual(messages, ["The database is of a newer version", "The search ended without a message (exit code none)", "The search could not be started: spawn node ENOENT"]);
  program.ask = () => Promise.resolve({ code: 1, out: "", err: "No such thing" });
  assert.deepEqual(await page.post("api/groups/group-a/search/cost", {}), { code: 502, body: { error: "No such thing" } });
});

test("a group is deleted with its search data", async (t) => {
  const { root, page, ended } = await setUp(t, freeSource("ashby", { postings: [billing], skipped: 0 }));
  const search = async (): Promise<Loose> => {
    await page.post("api/groups/group-a/search/start", { sources: ["ashby"] });
    return ended();
  };
  assert.equal((await search()).found.new, 1);
  const remove = (name: unknown) => page.post("api/groups/group-a/delete", { name });
  for (const [name, code] of [["Group", 409], ["", 409], [undefined, 400]] as const) assert.equal((await remove(name)).code, code);
  assert.equal((await state(page)).found.new, 1);
  assert.equal((await remove(" Group  A ")).code, 200);
  assert.equal(existsSync(join(root, "groups", "group-a")), false);
  const runsWithoutGroup = (): number => {
    const store = openStore(root);
    try {
      return listRuns(store, null).length;
    } finally {
      store.close();
    }
  };
  assert.equal(runsWithoutGroup(), 1);

  const isEmpty = async (): Promise<void> => {
    assert.equal((await page.post("api/groups", { name: "Group A" })).body.id, "group-a");
    const { filters, runs, starts, found } = await state(page);
    assert.deepEqual([filters, runs, starts, found.new], [null, [], [], 0]);
  };
  await isEmpty();
  // Deleted by another program, which knows nothing of the search.
  await page.post("api/groups/group-a/filters", FILTERS);
  assert.equal((await search()).found.new, 1);
  deleteGroup(root, "group-a");
  await isEmpty();
  assert.equal(runsWithoutGroup(), 2);

  // A broken group has only its id to confirm.
  writeFileSync(join(root, "groups", "group-a", "group.json"), "{");
  assert.equal((await fetch(`${page.url}api/groups/group-a/search`)).status, 409);
  assert.equal((await remove("group-a")).code, 200);
});

test("paid results are not lost without a word", async (t) => {
  const linkedin = fakeSource("linkedin", 1, async function* ({ report }) {
    await report({ source_run_id: "remote-1" });
    yield { postings: [billing], skipped: 0 };
    throw new Error("No connection");
  });
  const { root, page, ended } = await setUp(t, linkedin);
  const search = async (): Promise<Loose> => {
    await page.post("api/groups/group-a/search/start", await payment(page, 1));
    return ended();
  };
  const remove = (more = {}, name = "Group A") => page.post("api/groups/group-a/delete", { name, ...more });
  assert.equal((await search()).runs[0].can_continue, true);
  const refused = await remove();
  assert.deepEqual([refused.code, refused.body.unread_results], [409, true]);
  assert.equal((await remove({ lose_results: "yes" })).code, 400);
  assert.equal((await state(page)).runs.length, 1);
  writeFileSync(join(root, "groups", "group-a", "group.json"), "{");
  assert.equal((await remove({}, "group-a")).body.unread_results, true);
  assert.equal((await remove({ lose_results: true }, "group-a")).code, 200);

  // A run that is over does not stand in the way.
  await page.post("api/groups", { name: "Group A" });
  assert.equal((await remove()).code, 200);
});

test("a group that is made again outside the page starts empty", async (t) => {
  const { root, page, program, ended } = await setUp(t, freeSource("ashby", { postings: [billing], skipped: 0 }), paidSource("linkedin", 1, { postings: [map], skipped: 0 }));
  await page.post("api/groups/group-a/search/start", await payment(page, 1));
  await ended();
  assert.equal((await state(page)).found.new, 1);
  deleteGroup(root, "group-a");
  createGroup(root, "Group A");
  const { filters, runs, starts, found } = await state(page);
  assert.deepEqual([filters, runs, starts, found.new, found.taken, found.hidden], [null, [], [], 0, 0, 0]);
  assert.deepEqual(await page.get("api/groups/group-a/found"), []);
  const kept = JSON.parse((await program.ask(["search:runs", "--json"])).out) as { run: { cost_usd: number } }[];
  assert.deepEqual(kept.map(({ run }) => run.cost_usd), [0.5]);
});

test("changes of another origin are refused", async (t) => {
  const { page, program } = await setUp(t);
  for (const action of ["filters", "search/cost", "search/start", "search/continue", "found/take", "found/hide", "found/show", "delete"]) {
    assert.equal((await page.post(`api/groups/group-a/${action}`, { name: "Group A" }, { Origin: "http://evil.example" })).code, 403, action);
  }
  assert.equal(program.calls.length, 0);
  assert.ok(await state(page));
});

test("the real search program", async (t) => {
  const root = emptyRoot(t);
  const page = await openPage(t, root);
  await page.post("api/groups", { name: "Group A" });
  await page.post("api/groups/group-a/filters", FILTERS);
  // A mistake in this file is found before anybody is asked, so nothing goes over the network.
  writeFileSync(join(root, "search-boards.json"), "{");
  await page.post("api/groups/group-a/search/start", { sources: ["ashby"] });
  const [{ results, message }] = (await ended(page)).starts;
  assert.deepEqual([message, results[0].outcome, results[0].refusal], [null, "not_started", "source_problem"]);
  assert.match(results[0].reason, /search-boards\.json/);

  // Left by a server that ended before its search.
  const left = join(root, "work", "searches", "left.out");
  mkdirSync(join(root, "work", "searches"), { recursive: true });
  writeFileSync(left, "[]");
  utimesSync(left, new Date("2026-01-01"), new Date("2026-01-01"));
  const program = searchProgram(root);
  const lost = await program.start(["search:run", "nobody"]);
  assert.equal(lost.code, 1);
  assert.match(lost.err, /There is no group "nobody"/);
  assert.equal((await program.ask(["search:runs", "group-a", "--json"])).out.trim(), "[]");
  assert.deepEqual(readdirSync(join(root, "work", "searches")), []);
  assert.throws(() => program.start(["search:run", "a & calc.exe"]), /unsafe argument/);
});
