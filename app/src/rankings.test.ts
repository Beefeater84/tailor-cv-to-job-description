// The ranking of a group over HTTP. All data is invented.
// Cases: the view with and without a profile, and with a broken one; the version the page polls changes with the
// profile, an assessment, a hidden, a changed and a taken vacancy, and not by itself; an equal version makes
// nothing again; an unknown group; what the model covered is named by the profile; a ranking that does not end, runs out of
// memory or dies stops neither the other groups nor the server, and is made again only for a new version or by hand;
// a reading that was started is known in every tab; what is being read now is not offered again.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { updateProfile } from "../../tailor-cv/src/storage/index.ts";
import { GROUP } from "../../tailor-cv/src/testing/index.ts";
import type { Assessment, FoundVacancy } from "../../vacancy-search/src/contract/index.ts";
import { vacancyHash } from "../../vacancy-search/src/rank/index.ts";
import { openGroup } from "../../vacancy-search/src/run/index.ts";
import { openStore, saveAssessments, saveFoundToGroup } from "../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../vacancy-search/src/storage/index.ts";
import { foundVacancy } from "../../vacancy-search/src/testing/index.ts";
import { dropBatch, prepareAssessment, readCandidate } from "./rank/index.ts";
import type { RankingView } from "./rank/index.ts";
import { Rankings } from "./rankings.ts";
import { exampleRoot, openPage } from "./testing.ts";

const TEXT = "You build screens in TypeScript and GraphQL with Playwright tests. You have a valid work permit.";
const acorn = foundVacancy("Acorn", { title: "Senior Frontend Engineer", description: TEXT });
const birch = foundVacancy("Birch", { title: "Accountant", description: "You keep the books with SAP, Excel and Oracle." });

async function setUp(t: TestContext) {
  const root = exampleRoot(t);
  const change = (run: (store: Store) => void): void => {
    const store = openStore(root);
    try {
      run(store);
    } finally {
      store.close();
    }
  };
  change((store) => {
    openGroup(store, root, GROUP);
    saveFoundToGroup(store, GROUP, [birch, acorn]);
  });
  const page = await openPage(t, root);
  return {
    root, page, change,
    ranking: (): Promise<RankingView> => page.get(`api/groups/${GROUP}/ranking`) as Promise<RankingView>,
    version: async (): Promise<string> => (await page.get(`api/groups/${GROUP}/search`)).found.ranking_version,
  };
}

const reading = (root: string, vacancy: FoundVacancy): Assessment => ({
  schema_version: "1.0", found_vacancy_id: vacancy.id, fit: "possible", reason: "Builds screens.", missing: null,
  covered: [{ requirement: "TypeScript", quote: "TypeScript", profile_refs: ["prj-checkout", "skill-typescript"] }],
  restrictions: [{ kind: "right_to_work", text: "Work permit", quote: "a valid work permit", stops: "unknown", profile_refs: null }],
  vacancy_sha256: vacancyHash(vacancy), candidate_sha256: readCandidate(root)!.sha256, assessed_at: "2026-12-27T10:00:00.000Z", model: null, input_tokens: null, output_tokens: null,
});

test("a change of the profile, a reading or a vacancy gives a new ranking", async (t) => {
  const { root, page, change, ranking, version } = await setUp(t);
  const first = await ranking();
  assert.deepEqual([first.profile, first.vacancies.map(({ id }) => id), first.market.vacancies], ["ready", [acorn.id, birch.id], 2]);
  assert.deepEqual([first.vacancies[0]!.assessment, first.to_read + first.poor_left_out], [null, 2]);
  const versions = [await version()];
  assert.equal(await version(), versions[0]);
  const isNew = async (what: string): Promise<void> => {
    const next = await version();
    assert.ok(!versions.includes(next), what);
    versions.push(next);
  };

  change((store) => saveAssessments(store, GROUP, [reading(root, acorn)]));
  await isNew("a reading");
  const read = (await ranking()).vacancies.find(({ id }) => id === acorn.id)!;
  assert.deepEqual([read.band, read.assessment?.covered?.[0]?.shown_by.length, read.assessment?.outdated], ["possible", 2, null]);
  assert.ok(!JSON.stringify(read).includes("prj-checkout"), "names, not ids");

  updateProfile(root, [{ op: "add", block: "skills", value: { name: "Rust", evidence: ["prj-checkout"] }, origin: "candidate" }]);
  await isNew("the profile");
  assert.deepEqual((await ranking()).vacancies.find(({ id }) => id === acorn.id)?.assessment?.outdated, { vacancy: false, candidate: true });

  await page.post(`api/groups/${GROUP}/found/hide`, { ids: [birch.id] });
  await isNew("a hidden vacancy");
  assert.equal((await ranking()).market.vacancies, 1);
  change((store) => saveFoundToGroup(store, GROUP, [{ ...acorn, description: `${TEXT} And Rust.`, last_seen_at: "2026-12-26T09:00:00.000Z" }]));
  await isNew("another text");
  await page.post(`api/groups/${GROUP}/found/take`, { ids: [acorn.id] });
  await isNew("a taken vacancy: the others are compared with it");
  assert.equal((await fetch(`${page.url}api/groups/nobody/ranking`)).status, 404);
});

test("without a readable profile the list has no estimates", async (t) => {
  const { root, ranking, version } = await setUp(t);
  const before = await version();
  writeFileSync(join(root, "profile", "profile.json"), "{");
  assert.notEqual(await version(), before);
  const broken = await ranking();
  assert.deepEqual([broken.profile, broken.vacancies.length, broken.vacancies[0]!.estimate, broken.to_read], ["broken", 2, null, 0]);
  assert.match(broken.problem!, /not JSON/);
  rmSync(join(root, "profile"), { recursive: true });
  const missing = await ranking();
  assert.deepEqual([missing.profile, missing.problem, missing.market.skills?.every(({ state }) => state === null)], ["missing", null, true]);
});

test("one version is made once, and an error stays until somebody tries again", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const { root, page } = await setUp(t);
  const rankings = new Rankings(root);
  t.after(() => rankings.close());
  assert.equal(rankings.get(GROUP, "1"), rankings.get(GROUP, "1"));
  assert.equal((await rankings.get(GROUP, "1")).view.vacancies.length, 2);
  await assert.rejects(rankings.get("nobody", "1"), /There is no group/);
  assert.equal(rankings.get("nobody", "1"), rankings.get("nobody", "1"));
  assert.equal((await page.post(`api/groups/${GROUP}/ranking/retry`, {})).code, 200);
  assert.equal((await page.post("api/groups/nobody/ranking/retry", {})).code, 404);
});

/** A thread that gets stuck with the group "stuck", dies with "dies", and answers for the others when they are asked. */
const FAKE = `
  const { parentPort } = require("node:worker_threads");
  parentPort.on("message", ({ groupId, version }) => {
    if (groupId === "stuck") for (;;);
    if (groupId === "dies") process.exit(1);
    if (groupId === "large") { const all = []; for (;;) all.push(new Array(1e6).fill(Math.random())); }
    setTimeout(() => parentPort.postMessage({ view: { made: groupId } }), 20);
  });
  parentPort.postMessage("ready");`;

function fakeRankings(t: TestContext) {
  let threads = 0;
  const start = (): Worker => {
    threads++;
    return new Worker(FAKE, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 40 } });
  };
  const rankings = new Rankings("no-root", { limitMs: 500, start });
  t.after(() => rankings.close());
  return { rankings, threads: () => threads };
}

test("a ranking that does not end is stopped, and is not made again until something changes", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const { rankings, threads } = fakeRankings(t);
  const stuck = rankings.get("stuck", "1");
  const other = await Promise.race([rankings.get("other", "1"), stuck]);
  assert.deepEqual(other, { version: "1", view: { made: "other" } }, "another group does not wait");
  await assert.rejects(stuck, /too long/);
  const before = threads();
  await assert.rejects(rankings.get("stuck", "1"), /too long/);
  assert.equal(threads(), before, "nothing is started");
  assert.deepEqual((await rankings.get("other", "2")).version, "2");
  for (const group of ["dies", "large"]) {
    await assert.rejects(rankings.get(group, "1"), /broke off/, group);
    await assert.rejects(rankings.get(group, "1"), /broke off/, group);
  }
  const known = threads();
  await assert.rejects(rankings.get("dies", "2"), /broke off/);
  rankings.retry("dies");
  await assert.rejects(rankings.get("dies", "2"), /broke off/);
  assert.ok(threads() >= known + 1, "asked again for a new version and by hand");
});

test("while a group is ranked, a newer version waits for its turn", async (t) => {
  const { rankings } = fakeRankings(t);
  const [first, second] = await Promise.all([rankings.get("other", "1"), rankings.get("other", "2")]);
  assert.deepEqual([first.version, second.version], ["1", "1"], "the answer says which one it is of");
  assert.equal((await rankings.get("other", "2")).version, "2");
});

test("vacancies that are being read are counted, and not offered again until their batch is given back", async (t) => {
  const { root, page, change, ranking, version } = await setUp(t);
  const cedar = foundVacancy("Cedar", { title: "Senior Frontend Engineer", description: TEXT });
  change((store) => saveFoundToGroup(store, GROUP, [cedar]));
  const now = async (): Promise<number> => (await page.get(`api/groups/${GROUP}/search`)).reading.now;
  const before = await ranking();
  const versions = [await version()];
  assert.deepEqual([await now(), before.to_read, before.poor_left_out], [0, 2, 1]);

  let store = openStore(root);
  const { dir, vacancies } = await prepareAssessment(store, root, GROUP, { total: 1, batch: 1, poor: false, ids: null }).finally(() => store.close());
  versions.push(await version());
  const during = await ranking();
  assert.deepEqual([vacancies.length, await now(), during.to_read, during.poor_left_out], [1, 1, 1, 1]);
  assert.equal(during.vacancies.length, 3);
  assert.notEqual(versions[1], versions[0], "the page asks for the ranking again");

  store = openStore(root);
  const isDropped = dropBatch(store, root, dir!);
  store.close();
  assert.ok(isDropped);
  assert.deepEqual([await now(), (await ranking()).to_read, await version()], [0, 2, versions[0]]);
});

test("a reading whose window is closed gives its vacancies back", async (t) => {
  const { root, page, ranking } = await setUp(t);
  const store = openStore(root);
  await prepareAssessment(store, root, GROUP, { total: 1, batch: 1, poor: false, ids: null }).finally(() => store.close());
  const state = async () => (await page.get(`api/groups/${GROUP}/search`)).reading;
  assert.deepEqual([(await state()).now, typeof (await state()).touched_at, (await ranking()).to_read], [1, "string", 0]);
  await page.post(`api/groups/${GROUP}/assess/closed`, {});
  assert.deepEqual([(await state()).now, (await ranking()).to_read], [0, 1]);
});

test("a reading that was started is known in every tab", async (t) => {
  let now = 0;
  const root = exampleRoot(t);
  const page = await openPage(t, root, { readingNow: () => ({ now, touched_at: null }) });
  const reading = async () => (await page.get(`api/groups/${GROUP}/search`)).reading;
  assert.deepEqual(await reading(), { started: null, now: 0, touched_at: null });
  assert.equal((await page.post(`api/groups/${GROUP}/assess`, { wanted: 7, after: null })).code, 200);
  const { started } = await reading();
  assert.equal(started.wanted, 7);
  const second = await page.post(`api/groups/${GROUP}/assess`, { wanted: 7, after: null });
  assert.deepEqual([second.code, page.launches.length], [409, 1], "a tab that does not know of it");
  now = 5;
  assert.equal((await reading()).now, 5);
  assert.equal((await page.post(`api/groups/${GROUP}/assess/closed`, {})).code, 200);
  assert.equal((await reading()).started, null);
  assert.equal((await page.post(`api/groups/${GROUP}/assess`, { wanted: 3, after: null })).code, 200);
  assert.equal((await page.post(`api/groups/${GROUP}/assess`, { wanted: "3 & calc" })).code, 400);
});
