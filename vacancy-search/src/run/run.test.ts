// Searches of a group with sources that ask nobody.
// Cases:
// - several sources run side by side; one that fails or cannot be planned does not stop the others;
// - another process sees the state and the counts while a run goes on;
// - a paid source needs consent to its maximum; all paid runs together stay within it; without consent it is not even planned;
// - without a group or filters nothing is planned; a group deleted before the start or during the run stops the run;
// - a repeat asks a paid source only for newer postings: not after a cut run, other filters, many lost records, or with `full`;
// - a run without a single readable record has failed, and can be read again;
// - a paid start whose answer is lost blocks the next one; a refused start does not;
// - a database that is locked for longer than one wait loses neither the id of a paid run nor a page;
// - a company that crowds a paid run is named;
// - stopping keeps the pages and leaves runs that are continued without paying again; a paid run that has not started is over;
// - a run of a dead process is interrupted, also one of a process whose clock was wrong; it can be taken once;
// - a process that lost its run stores nothing more;
// - a paid run with unread results blocks a new one until it is continued or left; an interrupted free run is replaced;
// - a failed continuation keeps the cost; the unknown cost of a succeeded run is its maximum;
// - postings that cannot be stored give one warning;
// - a paid source is not started when another search of it was made, or the filters changed, since the price: also when
//   that search is over before the slow one comes to its start; a free source is;
// - the search data belongs to one group: a later group with the same id starts empty, the runs keep their cost, and a run
//   of the earlier group stores nothing in the later one;
// - filters from a proposal are of kind `examples`, others of kind `filters`; a repeated search and its price are the same with both;
// - a vacancy that came into the group in another way is taken, by the address of any of its postings.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { collected, runCounts, searchFilters } from "../collect/testing.ts";
import type { SourcePage, VacancySource } from "../collect/index.ts";
import { createApifySource } from "../sources/index.ts";
import { fakeApi } from "../sources/testing.ts";
import type { Answer } from "../sources/testing.ts";
import { WORKER_SILENT_MS, addRun, getProposal, listGroupFound, listRunWork, listRuns, saveProposal, setMark, takeRun } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { example } from "../storage/testing.ts";
import { continueSearch, getFilterSource, getFilters, listFound, listMarks, planSearch, saveFilters, saveProposedFilters, sourceObstacle, startSearch, viewOf } from "./index.ts";
import type { RunView, SearchContext } from "./index.ts";
import { fakeSource, freeSource, paidSource, rootWithGroup, writeGroup } from "./testing.ts";

type TestContext = Parameters<typeof rootWithGroup>[0];

const page = (...ids: string[]): SourcePage => ({ postings: ids.map((id) => collected(id, { company: { name: `Company ${id}`, website: null, size: null, industry: null, is_agency: null } })), skipped: 0 });

/** Never gives anything; ends when the search is stopped. */
const waitForStop = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    signal.addEventListener("abort", () => reject(signal.reason as Error));
  });

function setUp(t: TestContext, ...sources: VacancySource[]): SearchContext & { open: () => Store } {
  const { root, open } = rootWithGroup(t);
  const store = open();
  saveFilters(store, root, "group-a", searchFilters({ limit: 10 }));
  return { root, store, sources, open };
}

const views = (store: Store, now = new Date()): RunView[] => listRunWork(store, "group-a").map((work) => viewOf(work, now));
const foundCount = (store: Store): number => listGroupFound(store, "group-a").length;

test("sources run side by side and do not stop each other", async (t) => {
  let reached = (): void => {};
  const other = new Promise<void>((resolve) => (reached = resolve));
  const broken = fakeSource("broken", 0, async function* () {
    yield page("1");
    // Only when the other source runs at the same time does this one go on.
    await other;
    throw new Error("The server is down");
  });
  const working = fakeSource("working", 0, async function* ({ report }) {
    reached();
    report({ cost_usd: 0, warning: "One board is empty" });
    yield page("2", "3");
  });
  const unusable: VacancySource = { ...freeSource("unusable"), plan: () => Promise.reject(new Error("No key")) };
  const context = setUp(t, broken, working, unusable);
  const [first, second, third] = await startSearch(context, "group-a");
  assert.equal(first!.outcome, "failed");
  assert.equal(first!.run!.run.error, "The server is down");
  assert.deepEqual(first!.run!.run.counts, runCounts({ received: 1, new: 1, added: 1 }));
  assert.equal(second!.outcome, "succeeded");
  assert.deepEqual(second!.run!.warnings, ["One board is empty"]);
  assert.deepEqual([third!.outcome, third!.reason, third!.run], ["not_started", "No key", null]);
  assert.equal(foundCount(context.store), 3);

  const again = await startSearch({ ...context, sources: [working] }, "group-a");
  assert.deepEqual(again[0]!.run!.run.counts, runCounts({ received: 2, known: 2 }));
});

test("another process sees a run while it goes on", async (t) => {
  const seen: RunView[] = [];
  const context = setUp(
    t,
    fakeSource("board", 0, async function* () {
      yield page("1", "2");
      seen.push(...views(other));
      await Promise.resolve();
    }),
  );
  const other = context.open();
  await startSearch(context, "group-a");
  assert.equal(seen[0]!.status, "running");
  assert.equal(seen[0]!.run.counts!.received, 2);
  assert.equal(views(other)[0]!.status, "succeeded");
});

test("a paid source needs consent to its maximum", async (t) => {
  const paid = paidSource("paid", 1.5, page("1"));
  const second = paidSource("second", 0.6, page("2"));
  const free = freeSource("free", page("3"));
  const context = setUp(t, paid, second, free);
  const outcomes = async (options: Parameters<typeof startSearch>[2]): Promise<string[]> => (await startSearch(context, "group-a", options)).map(({ outcome }) => outcome);

  const unplanned: VacancySource = { ...paid, plan: () => assert.fail("it was planned") };
  assert.deepEqual((await startSearch({ ...context, sources: [unplanned, free] }, "group-a")).map(({ outcome }) => outcome), ["skipped", "succeeded"]);

  const [named] = await startSearch(context, "group-a", { only: ["paid"] });
  assert.deepEqual([named!.outcome, named!.refusal], ["not_started", "no_consent"]);
  assert.match(named!.reason!, /up to 1\.50 USD.*--max-cost 1\.50/);
  assert.deepEqual((await startSearch(context, "group-a", { only: ["paid"], maxCostUsd: 1.49 })).map(({ outcome, refusal }) => [outcome, refusal]), [["not_started", "too_expensive"]]);
  assert.equal(paid.asked.length, 0);

  // Together they cost more than what is accepted.
  assert.deepEqual(await outcomes({ maxCostUsd: 2 }), ["succeeded", "not_started", "succeeded"]);
  assert.equal(second.asked.length, 0);
  assert.equal(views(context.store).find(({ run }) => run.source === "paid")!.run.cost_usd, 0.75);
});

test("without a group or filters nothing is paid", async (t) => {
  const paid = paidSource("paid", 1, page("1"));
  const context = setUp(t, paid);
  const options = { maxCostUsd: 5 };
  await assert.rejects(startSearch(context, "group-b", options), /There is no group "group-b"/);
  await assert.rejects(startSearch(context, "../group-a", options), /Not a valid group id/);
  writeGroup(context.root, "group-b");
  await assert.rejects(startSearch(context, "group-b", options), /has no filters/);
  await assert.rejects(async () => planSearch(context, "group-b"), /has no filters/);

  const deleteGroup = (): void => rmSync(join(context.root, "groups", "group-a"), { recursive: true });
  const slow: VacancySource = {
    ...paid,
    plan: (request) => {
      deleteGroup();
      return paid.plan(request);
    },
  };
  const [result] = await startSearch({ ...context, sources: [slow] }, "group-a", options);
  assert.equal(result!.outcome, "not_started");
  assert.equal(paid.asked.length, 0);

  writeGroup(context.root, "group-a");
  const during = fakeSource("board", 0, async function* () {
    yield page("1");
    deleteGroup();
    yield page("2");
  });
  const [stopped] = await startSearch({ ...context, sources: [during] }, "group-a");
  assert.match(stopped!.reason!, /There is no group "group-a"/);
  assert.equal(foundCount(context.store), 1);
});

test("a repeat asks a paid source only for newer postings", async (t) => {
  const paid = paidSource("paid", 1, page("1"));
  const free = freeSource("free", page("2"));
  const context = setUp(t, paid, free);
  let time = new Date("2026-12-10T12:00:00Z");
  const search = async (options = {}): Promise<string | null> => {
    await startSearch({ ...context, now: () => time }, "group-a", { maxCostUsd: 1, ...options });
    time = new Date(time.getTime() + 60_000);
    return paid.asked.at(-1)!.since;
  };
  assert.equal(await search(), null);
  assert.equal(await search(), "2026-12-09T12:00:00.000Z");
  assert.equal(await search({ full: true }), null);
  assert.equal(free.asked.at(-1)!.since, null);
  assert.equal((await planSearch({ ...context, now: () => time }, "group-a"))[0]!.since, "2026-12-09T12:02:00.000Z");

  saveFilters(context.store, context.root, "group-a", searchFilters({ limit: 11 }));
  assert.equal(await search(), null);
});

test("a run that was cut or lost many records is no base for a repeat", async (t) => {
  const page10 = page(...Array.from({ length: 10 }, (_, i) => String(i)));
  const repeats = async (limit: number, answer: SourcePage): Promise<boolean> => {
    const paid = paidSource("paid", 1, answer);
    const context = setUp(t, paid);
    saveFilters(context.store, context.root, "group-a", searchFilters({ limit }));
    for (let i = 0; i < 2; i++) assert.equal((await startSearch(context, "group-a", { maxCostUsd: 1 }))[0]!.outcome, "succeeded");
    return paid.asked[1]!.since !== null;
  };
  assert.equal(await repeats(10, page("1", "2")), true);
  // The source was asked for 10, whatever the limit of the filters is.
  assert.equal(await repeats(6000, page10), false);
  assert.equal(await repeats(3, page("1", "2", "3")), true);
  assert.equal(await repeats(3, page("1", "2", "3", "4")), false);
  assert.equal(await repeats(10, { ...page("1", "2", "3"), skipped: 1 }), false);
});

test("a run whose records cannot be read has failed and can be read again", async (t) => {
  let isKnown = false;
  const paid = fakeSource("paid", 1, async function* ({ source_run_id, report }) {
    if (source_run_id === null) await report({ source_run_id: "remote-1" });
    yield isKnown ? page("1", "2") : { postings: [collected("1", { url: "nowhere" })], skipped: 1 };
    await report({ cost_usd: 0.02 });
  });
  const context = setUp(t, paid);
  const [result] = await startSearch(context, "group-a", { maxCostUsd: 1 });
  assert.equal(result!.outcome, "failed");
  assert.match(result!.reason!, /None of the 2 records could be used/);
  assert.equal(result!.run!.run.cost_usd, 0.02);
  assert.match((await startSearch(context, "group-a", { maxCostUsd: 1 }))[0]!.reason!, /search:continue/);
  isKnown = true;
  assert.equal((await continueSearch(context, result!.run!.run.id)).outcome, "succeeded");
  assert.equal(foundCount(context.store), 2);
});

test("a paid start without an answer is not repeated", async (t) => {
  let answer: Answer = { json: {}, status: 502 };
  let starts = 0;
  const { fetch } = await fakeApi(t, ({ method, url }) => {
    if (method === "POST") {
      starts++;
      return answer;
    }
    if (url.pathname.endsWith("/users/me/limits")) return { json: { data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } } };
    if (url.pathname.endsWith("/users/me")) return { json: { data: { plan: { tier: "FREE" } } } };
    return { json: { data: { pricingInfos: [{ pricingPerEvent: { actorChargeEvents: { "apify-default-dataset-item": { eventPriceUsd: 0.005 } } } }] } } };
  });
  const context = setUp(t, createApifySource({ token: "token", fetch, pauseMs: 1 }));
  const search = async (leaveUnfinished = false) => (await startSearch(context, "group-a", { maxCostUsd: 1, leaveUnfinished }))[0]!;
  // Lost on the way back, once as an error of a gateway and once as a broken connection.
  for (const lost of [answer, { send: (response) => void response.destroy() } satisfies Answer]) {
    answer = lost;
    const first = await search(true);
    assert.equal(first.outcome, "failed");
    assert.deepEqual([first.run!.is_start_uncertain, first.run!.can_continue, first.run!.run.cost_usd], [true, false, null]);
    const before = starts;
    const second = await search();
    assert.deepEqual([second.outcome, second.refusal], ["not_started", "uncertain_start"]);
    assert.match(second.reason!, /may have started at the source.*--leave-unfinished/);
    assert.equal(starts, before);
    await assert.rejects(async () => continueSearch(context, first.run!.run.id), /not known/);
  }
  // A start that Apify refused has cost nothing, and does not stand in the way.
  answer = { json: { error: { message: "Not enough memory" } }, status: 402 };
  const refused = await search(true);
  assert.deepEqual([refused.outcome, refused.run!.run.cost_usd, refused.run!.is_start_uncertain], ["failed", 0, false]);
  assert.equal((await search()).outcome, "failed");
});

test("a database that is busy for long loses nothing", async (t) => {
  const paid = fakeSource("paid", 1, async function* ({ report }) {
    await lock();
    await report({ source_run_id: "remote-1" });
    await lock();
    yield page("1", "2");
    await report({ cost_usd: 0.5 });
  });
  const context = setUp(t, paid);
  // The wait for the database is 5 seconds; it is made short, not the lock long.
  context.store.db.exec("PRAGMA busy_timeout = 20");
  /** Another process that holds the database for much longer than one wait. */
  async function lock(): Promise<void> {
    const code = `
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(require("node:worker_threads").workerData, { timeout: 5000 });
      db.exec("BEGIN IMMEDIATE");
      require("node:worker_threads").parentPort.postMessage("locked");
      setTimeout(() => { db.exec("COMMIT"); db.close(); }, 200);`;
    const worker = new Worker(code, { eval: true, workerData: context.store.path, execArgv: ["--no-warnings"] });
    await once(worker, "message");
  }
  const [result] = await startSearch(context, "group-a", { maxCostUsd: 1 });
  assert.equal(result!.outcome, "succeeded");
  assert.equal(result!.run!.run.source_run_id, "remote-1");
  assert.deepEqual(result!.run!.run.counts, runCounts({ received: 2, new: 2, added: 2 }));
});

test("a paid run names a company that crowds it", async (t) => {
  const agency = Array.from({ length: 5 }, (_, i) => collected(String(i), { title: `Engineer in Town ${i}` }));
  const context = setUp(t, paidSource("paid", 1, { postings: [...agency, ...page("6", "7", "8", "9", "10").postings], skipped: 0 }));
  const [result] = await startSearch(context, "group-a", { maxCostUsd: 1 });
  assert.match(result!.run!.warnings[0]!, /5 of the 10 postings .* Acorn\. .*companies_exclude/);
  assert.equal(foundCount(context.store), 10);
});

test("a stopped search is continued without paying again", async (t) => {
  let started = 0;
  const stop = new AbortController();
  const paid = fakeSource("paid", 1, async function* ({ source_run_id, report, signal }) {
    if (source_run_id === null) {
      started++;
      report({ source_run_id: "remote-1" });
    }
    yield page("1");
    if (source_run_id === null) await waitForStop(signal);
    yield page("2");
    report({ cost_usd: 0.4 });
  });
  const free = fakeSource("free", 0, async function* ({ signal }) {
    yield page("3");
    if (!stop.signal.aborted) {
      stop.abort(new Error("Stopped"));
      await waitForStop(signal);
    }
  });
  const context = setUp(t, paid, free);
  const [first, second] = await startSearch({ ...context, signal: stop.signal }, "group-a", { maxCostUsd: 1 });
  for (const result of [first!, second!]) {
    assert.equal(result.outcome, "interrupted");
    assert.deepEqual([result.run!.status, result.run!.can_continue, result.run!.run.state], ["interrupted", true, "running"]);
  }
  assert.equal(foundCount(context.store), 2);

  const continued = await continueSearch(context, first!.run!.run.id);
  assert.equal(continued.outcome, "succeeded");
  assert.deepEqual(continued.run!.run.counts, runCounts({ received: 2, new: 2, added: 2 }));
  assert.equal(continued.run!.run.cost_usd, 0.4);
  assert.equal(continued.run!.run.started_at, first!.run!.run.started_at);
  assert.equal(started, 1);
  assert.equal((await continueSearch(context, second!.run!.run.id)).outcome, "succeeded");
  await assert.rejects(async () => continueSearch(context, first!.run!.run.id), /has succeeded/);

  const early = fakeSource("early", 1, async function* ({ signal }) {
    yield await waitForStop(signal);
  });
  const stopEarly = new AbortController();
  const [result] = await startSearch({ ...context, sources: [early], signal: stopEarly.signal, onChange: () => stopEarly.abort(new Error("Stopped")) }, "group-a", { maxCostUsd: 1 });
  assert.deepEqual([result!.outcome, result!.run!.run.cost_usd, result!.run!.can_continue], ["failed", 0, false]);
});

test("the run of a dead process is interrupted and can be taken once", (t) => {
  const { store, open } = setUp(t);
  const now = new Date("2026-12-10T12:00:00Z");
  const { id } = addRun(store, { ...example("run"), state: "running", finished_at: null, error: null }, "group-a");
  assert.equal(views(store, now)[0]!.status, "interrupted");
  const other = open();
  takeRun(store, id, "worker-1", { now, since: null });
  assert.throws(() => takeRun(other, id, "worker-2", { now, since: null }), /another process/);
  const later = (ms: number): Date => new Date(now.getTime() + ms);
  assert.equal(views(other, later(WORKER_SILENT_MS - 1))[0]!.status, "running");
  assert.equal(views(other, later(WORKER_SILENT_MS))[0]!.status, "interrupted");
  assert.equal(views(other, later(-60 * 60_000))[0]!.status, "interrupted");
  takeRun(other, id, "worker-2", { now: later(WORKER_SILENT_MS), since: null });
  assert.throws(() => takeRun(store, id, "worker-1", { now: later(WORKER_SILENT_MS), since: null }), /another process/);
});

test("a process that lost its run stores nothing more", async (t) => {
  const context = setUp(
    t,
    fakeSource("board", 0, async function* () {
      yield page("1");
      const { run } = listRunWork(other, "group-a")[0]!;
      takeRun(other, run.id, "worker-2", { now: new Date(Date.now() + WORKER_SILENT_MS), since: null });
      yield page("2");
    }),
  );
  const other = context.open();
  const [result] = await startSearch(context, "group-a");
  assert.equal(result!.outcome, "interrupted");
  assert.match(result!.reason!, /Another process/);
  assert.equal(foundCount(context.store), 1);
  assert.equal(listRunWork(context.store, "group-a")[0]!.worker, "worker-2");
});

test("two searches of one source do not run at once", async (t) => {
  const context = setUp(
    t,
    fakeSource("paid", 1, async function* ({ report }) {
      report({ source_run_id: "remote-1" });
      const [second] = await startSearch({ ...context, store: other }, "group-a", { maxCostUsd: 1, leaveUnfinished: true });
      assert.match(second!.reason!, /still going on/);
      const { run } = listRunWork(other, "group-a")[0]!;
      await assert.rejects(async () => continueSearch({ ...context, store: other }, run.id), /still going on/);
      yield page("1");
      report({ cost_usd: 1 });
    }),
  );
  const other = context.open();
  assert.equal((await startSearch(context, "group-a", { maxCostUsd: 1 }))[0]!.outcome, "succeeded");
});

test("a paid run with unread results blocks a new one", async (t) => {
  let isDown = true;
  const paid = fakeSource("paid", 1, async function* ({ source_run_id, report }) {
    if (source_run_id === null) report({ source_run_id: `remote-${paid.asked.length}` });
    if (isDown) throw new Error("No connection");
    yield page("1");
    report({ cost_usd: 0.2 });
    throw new Error("The run at the source ended as FAILED");
  });
  const context = setUp(t, paid);
  const search = async (leaveUnfinished = false) => (await startSearch(context, "group-a", { maxCostUsd: 1, leaveUnfinished }))[0]!;
  const first = await search();
  assert.deepEqual([first.outcome, first.run!.can_continue], ["failed", true]);
  const blocked = await search();
  assert.match(blocked.reason!, /search:continue -- .*--leave-unfinished/);
  assert.deepEqual([blocked.refusal, sourceObstacle(views(context.store), "paid")?.run_id], ["unread_results", first.run!.run.id]);
  assert.equal(paid.asked.length, 1);
  assert.equal((await search(true)).outcome, "failed");

  isDown = false;
  const last = views(context.store)[0]!.run.id;
  const continued = await continueSearch(context, last);
  assert.deepEqual([continued.outcome, continued.run!.run.cost_usd, continued.run!.can_continue], ["failed", 0.2, false]);
  assert.equal(paid.asked.length, 3);
  await assert.rejects(async () => continueSearch(context, last), /nothing to continue/);
  // Its results are read, and the one before was left on purpose.
  assert.equal((await search()).outcome, "failed");
  assert.equal(paid.asked.length, 4);
});

test("interrupted runs that cannot be paid for twice are replaced", async (t) => {
  const context = setUp(t, freeSource("free", page("1")), paidSource("paid", 1, page("2")));
  const base = { ...example("run"), state: "running", finished_at: null, error: null, cost_usd: null, source_run_id: null } as const;
  addRun(context.store, { ...base, id: "old-free", source: "free", max_cost_usd: 0 }, "group-a");
  addRun(context.store, { ...base, id: "old-paid", source: "paid", max_cost_usd: 1 }, "group-a");
  const [free, paid] = await startSearch(context, "group-a", { maxCostUsd: 1 });
  assert.equal(free!.outcome, "succeeded");
  assert.match(paid!.reason!, /may have started at the source/);
  await assert.rejects(async () => continueSearch(context, "old-paid"), /broke off while it was being started/);
  assert.equal((await startSearch(context, "group-a", { maxCostUsd: 1, leaveUnfinished: true }))[1]!.outcome, "succeeded");
  const old = views(context.store).filter(({ run }) => run.id.startsWith("old-"));
  assert.deepEqual(old.map(({ status }) => status), ["failed", "failed"]);
});

test("an unknown cost is the maximum, and postings that cannot be stored give one warning", async (t) => {
  const silent = fakeSource("paid", 1, async function* ({ report }) {
    report({ source_run_id: "remote-1" });
    yield { postings: [collected("1", { url: "nowhere" }), collected("2", { title: " " }), collected("3")], skipped: 0 };
  });
  const context = setUp(t, silent);
  const [result] = await startSearch(context, "group-a", { maxCostUsd: 1 });
  assert.equal(result!.run!.run.cost_usd, 1);
  assert.equal(result!.run!.warnings.length, 2);
  assert.match(result!.run!.warnings[0]!, /^2 of 3 records could not be used, for example "1": .*url/);
  assert.match(result!.run!.warnings[1]!, /did not say what the run cost/);
});

test("the same paid search is not paid twice", async (t) => {
  const paid = paidSource("paid", 1, page("1"));
  const context = setUp(t, paid);
  const options = { maxCostUsd: 1 };
  /** The source with a price that takes long: meanwhile `during` happens. */
  const slow = (source: VacancySource, during: () => unknown): SearchContext => ({
    ...context,
    sources: [{ ...source, plan: async (request) => (await during(), source.plan(request)) }],
  });
  const refused = async (search: ReturnType<typeof startSearch>): Promise<void> => {
    const before = paid.asked.length;
    const [result] = await search;
    assert.deepEqual([result!.outcome, result!.refusal, result!.run], ["not_started", "outdated_price", null]);
    assert.equal(paid.asked.length, before);
  };

  // Another process pays and ends while this one still asks for the price.
  const [late] = await startSearch(slow(paid, () => startSearch({ ...context, store: context.open() }, "group-a", options)), "group-a", options);
  assert.deepEqual([late!.outcome, late!.refusal, paid.asked.length], ["not_started", "outdated_price", 1]);

  // The price was shown before a search, or for other filters.
  const currentBasis = async (): Promise<string> => (await planSearch(context, "group-a"))[0]!.basis;
  const basis = await currentBasis();
  const accepted = { ...options, basis: { paid: basis } };
  assert.equal((await startSearch(context, "group-a", accepted))[0]!.outcome, "succeeded");
  await refused(startSearch(context, "group-a", accepted));
  const next = await currentBasis();
  const change = (limit: number): unknown => saveFilters(context.store, context.root, "group-a", searchFilters({ limit }));
  change(11);
  await refused(startSearch(context, "group-a", { ...options, basis: { paid: next } }));
  change(10);
  assert.equal(await currentBasis(), next, "the same filters again");
  await refused(startSearch(slow(paid, () => change(12)), "group-a", { ...options, basis: { paid: next } }));

  const free = freeSource("free", page("2"));
  const [result] = await startSearch(slow(free, () => startSearch({ ...context, sources: [free] }, "group-a")), "group-a");
  assert.equal(result!.outcome, "succeeded");
});

test("a later group with the same id has nothing of the earlier one", async (t) => {
  const context = setUp(t, freeSource("free", page("1")), paidSource("paid", 1, page("2")));
  const { store, root } = context;
  await startSearch(context, "group-a", { maxCostUsd: 1 });
  writeGroup(root, "group-a", ["vacancy-1"]);
  assert.equal(listFound(store, root, "group-a").length, 2, "a change of the group is no new group");

  const makeAgain = (createdAt: string): void => {
    rmSync(join(root, "groups", "group-a"), { recursive: true });
    writeGroup(root, "group-a", null, createdAt);
  };
  makeAgain("2026-12-20T09:00:00.000Z");
  assert.equal(getFilters(store, root, "group-a"), null);
  assert.deepEqual([listFound(store, root, "group-a"), views(store)], [[], []]);
  assert.deepEqual(listRuns(store, null).map(({ cost_usd }) => cost_usd).sort(), [0, 0.5]);
  await assert.rejects(startSearch(context, "group-a"), /has no filters/);

  // The group is replaced while a price is asked, and while a source is read.
  const filters = (): unknown => saveFilters(store, root, "group-a", searchFilters());
  filters();
  const paid = paidSource("paid", 1, page("3"));
  const late: VacancySource = { ...paid, plan: (request) => (makeAgain("2026-12-21T09:00:00.000Z"), filters(), paid.plan(request)) };
  const [stopped] = await startSearch({ ...context, sources: [late] }, "group-a", { maxCostUsd: 1 });
  assert.match(stopped!.reason!, /deleted and made again/);
  assert.equal(paid.asked.length, 0);
  const during = fakeSource("board", 0, async function* () {
    yield page("4");
    makeAgain("2026-12-22T09:00:00.000Z");
    yield page("5");
  });
  const [broken] = await startSearch({ ...context, sources: [during] }, "group-a");
  assert.match(broken!.reason!, /was removed during the run/);
  assert.deepEqual([listFound(store, root, "group-a"), views(store)], [[], []]);
});

test("a vacancy that is in the group already is taken", async (t) => {
  const context = setUp(t, freeSource("free", page("1", "2", "3")));
  const { store, root } = context;
  await startSearch(context, "group-a");
  const idOf = (url: string): string => listFound(store, root, "group-a").find(({ vacancy }) => vacancy.postings.some((posting) => posting.url === url))!.vacancy.id;
  const [first, second] = ["1", "2"].map((id) => idOf(`https://jobs.example/${id}`)) as [string, string];
  mkdirSync(join(root, "vacancies", "read-by-address"), { recursive: true });
  writeFileSync(join(root, "vacancies", "read-by-address", "vacancy.json"), JSON.stringify({ source_url: "https://JOBS.example/1" }));
  const taken = (): unknown[] => listMarks(store, root, "group-a").filter(({ mark }) => mark === "taken").map(({ found_vacancy_id, vacancy_id }) => [found_vacancy_id, vacancy_id]);
  assert.deepEqual(taken(), []);
  // The file of the last one is missing.
  writeGroup(root, "group-a", ["read-by-address", "elsewhere"]);
  assert.deepEqual(taken(), [[first, "read-by-address"]]);
  assert.deepEqual(listFound(store, root, "group-a", "taken").map(({ mark }) => mark.vacancy_id), ["read-by-address"]);
  // A mark wins over an address.
  setMark(store, "group-a", { found_vacancy_id: second, mark: "taken", vacancy_id: "read-by-address" });
  assert.deepEqual(taken(), [[second, "read-by-address"]]);
  setMark(store, "group-a", { found_vacancy_id: second, mark: "new", vacancy_id: null });
  setMark(store, "group-a", { found_vacancy_id: first, mark: "hidden", vacancy_id: null });
  assert.deepEqual(taken(), [[first, "read-by-address"]]);
  writeGroup(root, "group-a");
  assert.equal(listMarks(store, root, "group-a").find(({ found_vacancy_id }) => found_vacancy_id === first)!.mark, "hidden");
});

test("filters from a proposal keep their examples, and are searched with like others", async (t) => {
  const paid = paidSource("paid", 1, page("1"));
  const context = setUp(t, paid);
  const { store, root } = context;
  const basis = async (): Promise<string> => (await planSearch(context, "group-a"))[0]!.basis;
  const kindOf = (): unknown[] => { const source = getFilterSource(store, root, "group-a")!; return [source.kind, source.example_vacancy_ids]; };
  assert.deepEqual(kindOf(), ["filters", null]);
  await startSearch(context, "group-a", { maxCostUsd: 1 });
  const before = await basis();

  const proposal = saveProposal(store, "group-a", example("proposal"));
  assert.equal(await basis(), before, "a proposal is no filter");
  const edited = searchFilters({ limit: 10 });
  assert.throws(() => saveProposedFilters(store, root, "group-a", edited, "2026-12-01T00:00:00.000Z"), /replaced by a newer one\. Nothing was saved/);
  assert.throws(() => saveProposedFilters(store, root, "group-a", { ...edited, limit: 0 }, proposal.proposed_at), /limit/);
  assert.deepEqual([kindOf(), getProposal(store, "group-a")], [["filters", null], proposal], "all or nothing");
  assert.deepEqual(saveProposedFilters(store, root, "group-a", edited, proposal.proposed_at), edited);
  assert.deepEqual([kindOf(), getProposal(store, "group-a"), getFilters(store, root, "group-a")], [["examples", proposal.examples.map(({ vacancy_id }) => vacancy_id)], null, edited]);
  assert.throws(() => saveProposedFilters(store, root, "group-a", edited, proposal.proposed_at), /saved or discarded already/);

  assert.equal(await basis(), before, "the price is for the filters, wherever they come from");
  assert.equal((await startSearch(context, "group-a", { maxCostUsd: 1, basis: { paid: before } }))[0]!.outcome, "succeeded");
  assert.notEqual(paid.asked[1]!.since, null, "the repeat builds on the run before");
  saveFilters(store, root, "group-a", edited);
  assert.deepEqual(kindOf(), ["filters", null]);
});
