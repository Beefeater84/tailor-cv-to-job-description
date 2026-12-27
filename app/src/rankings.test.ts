// The ranking of a group over HTTP. All data is invented.
// Cases: the view with and without a profile, and with a broken one; the version the page polls changes with the
// profile, an assessment, a hidden and a changed vacancy, and not with a taken one or by itself; an equal version makes
// nothing again; an unknown group; an error does not stay; what the model covered is named by the profile.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { updateProfile } from "../../tailor-cv/src/storage/index.ts";
import { GROUP } from "../../tailor-cv/src/testing/index.ts";
import type { Assessment, FoundVacancy } from "../../vacancy-search/src/contract/index.ts";
import { vacancyHash } from "../../vacancy-search/src/rank/index.ts";
import { openGroup } from "../../vacancy-search/src/run/index.ts";
import { openStore, saveAssessments, saveFoundToGroup } from "../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../vacancy-search/src/storage/index.ts";
import { foundVacancy } from "../../vacancy-search/src/testing/index.ts";
import { readCandidate } from "./rank/index.ts";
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
  assert.equal(await version(), versions.at(-1), "taking changes no order and no count");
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

test("one version is made once, and an error is not kept", async (t) => {
  const { root } = await setUp(t);
  const rankings = new Rankings(root);
  t.after(() => rankings.close());
  assert.equal(rankings.get(GROUP, "1"), rankings.get(GROUP, "1"));
  const [one, two] = await Promise.all([rankings.get(GROUP, "1"), rankings.get(GROUP, "2")]);
  assert.ok(one !== two);
  await assert.rejects(rankings.get("nobody", "1"), /There is no group/);
  await assert.rejects(rankings.get("nobody", "1"), /There is no group/);
});
