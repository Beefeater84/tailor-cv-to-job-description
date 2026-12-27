// The look-alike search over HTTP; the test plays the connected agent. All data is invented.
// Cases: nothing without a vacancy in the group; the fixed words of the window; a start is known in every tab, a second
// one is refused, and one whose window does not open is forgotten; the proposal with names instead of ids; it is outdated
// after a change of the group; saved as it is or edited it gives filters from examples, broken ones are refused and it
// stays; a proposal that was replaced, saved or discarded meanwhile; the ranking is compared with the vacancies of the group.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { addToGroup, addVacancy, createGroup, removeFromGroup } from "../../tailor-cv/src/storage/index.ts";
import type { Loose } from "../../tailor-cv/src/testing/index.ts";
import { toVacancyContract } from "../../vacancy-search/src/contract/index.ts";
import type { FilterProposal } from "../../vacancy-search/src/contract/index.ts";
import { openGroup } from "../../vacancy-search/src/run/index.ts";
import { openStore, saveFoundToGroup, saveProposal } from "../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../vacancy-search/src/storage/index.ts";
import { foundVacancy, posting } from "../../vacancy-search/src/testing/index.ts";
import type { ServerOptions } from "./server.ts";
import { exampleHash, readExamples } from "./similar/examples.ts";
import { prepareProposal } from "./similar/index.ts";
import { emptyRoot, openPage } from "./testing.ts";

const TEXT = "You build RAG pipelines with Python, LangChain, PostgreSQL, Docker and Kubernetes.";

async function setUp(t: TestContext, options: Partial<ServerOptions> = {}) {
  const root = emptyRoot(t);
  const { id: group } = createGroup(root, "Group A");
  const withStore = <T>(run: (store: Store) => T): T => {
    const store = openStore(root);
    try {
      openGroup(store, root, group);
      return run(store);
    } finally {
      store.close();
    }
  };
  const page = await openPage(t, root, options);
  const add = (company: string): string => {
    const { id } = addVacancy(root, { ...toVacancyContract(foundVacancy(company, { title: "AI Engineer", description: TEXT, postings: [posting(company.toLowerCase())] })) });
    addToGroup(root, group, [id]);
    return id;
  };
  /** What the step would store for the vacancies of now. */
  const propose = (proposed_at = new Date(Date.now() + 1000).toISOString()): string => {
    withStore((store) => {
      const examples = readExamples(store, root, group).examples.map((example) => ({ vacancy_id: example.id, sha256: exampleHash(example) }));
      const first = examples[0]!.vacancy_id;
      const open = { titles_exclude: null, work_formats: null, company_size: null, years_of_experience: null, languages: null };
      const proposal: FilterProposal = {
        schema_version: "1.0", filters: { ...open, titles_include: ["AI Engineer"], countries: ["PT"] }, reasons: { ...open, titles_include: "Both are called so.", countries: "Both are in Portugal." },
        summary: "AI work.", examples, titles_not_met: null, read: [{ vacancy_id: first, filter: "countries", quote: "Lisbon" }], proposed_at, model: null, input_tokens: null, output_tokens: null,
      };
      saveProposal(store, group, proposal);
    });
    return proposed_at;
  };
  const path = `api/groups/${group}`;
  return {
    root, page, group, add, propose, withStore,
    post: (action: string, body: unknown = {}) => page.post(`${path}/${action}`, body),
    search: (): Promise<Loose> => page.get(`${path}/search`),
    ranking: (): Promise<Loose> => page.get(`${path}/ranking`),
  };
}

test("a window for a proposal is opened once, and every tab knows of it", async (t) => {
  let now = 0;
  const { page, add, post, propose, search } = await setUp(t, { proposalNow: () => ({ now, touched_at: null }) });
  assert.deepEqual((await search()).similar, { started: null, now: 0, touched_at: null, examples: 0, reads: 0, proposal: null });
  assert.equal((await post("similar", { after: null })).code, 409, "nothing to look for more of");
  for (const company of ["Oak", "Ash", "Elm", "Fir", "Birch", "Acorn"]) add(company);
  const opened = await post("similar", { after: null, urls: ["x & calc.exe"] });
  assert.equal(opened.code, 200);
  assert.deepEqual(page.launches.map(({ prompt }) => prompt), ["/similar-vacancies From the groups page. Group group-a: propose filters from its vacancies"]);
  const { similar, reading } = await search();
  assert.deepEqual([similar.examples, similar.reads, similar.started.wanted, reading.started], [6, 5, 5, null], "it is not the reading");
  assert.deepEqual([(await post("similar", { after: null })).code, page.launches.length], [409, 1]);
  now = 5;
  assert.equal((await search()).similar.now, 5);
  await post("similar/closed");
  assert.equal((await search()).similar.started, null);
  await post("similar", { after: null });
  const proposed_at = propose();
  assert.equal((await post("similar/discard", { proposed_at })).code, 200);
  assert.equal((await search()).similar.started, null, "its window has done its work");
  assert.equal((await page.post("api/groups/nobody/similar", {})).code, 404);
});

test("a window that is closed gives its folder back", async (t) => {
  const { root, group, add, post, search } = await setUp(t);
  add("Acorn");
  const store = openStore(root);
  await prepareProposal(store, root, group).finally(() => store.close());
  const { now, touched_at } = (await search()).similar;
  assert.deepEqual([now, typeof touched_at], [1, "string"]);
  assert.equal((await post("similar/closed")).code, 200);
  assert.deepEqual([(await search()).similar.now, (await search()).similar.touched_at], [0, null], "also after a reload and in other tabs");
});

test("a window that does not open is no start", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const { add, post, search } = await setUp(t, { open: () => Promise.reject(new Error("no terminal")) });
  add("Acorn");
  assert.equal((await post("similar", { after: null })).code, 500);
  assert.equal((await search()).similar.started, null);
});

test("a proposal is shown with names, and saved as filters from examples", async (t) => {
  const { root, group, add, post, propose, search } = await setUp(t);
  const acorn = add("Acorn");
  add("Birch");
  const proposed_at = propose();
  const { proposal } = (await search()).similar;
  assert.deepEqual([proposal.examples, proposal.read, proposal.is_outdated], [[{ name: "AI Engineer, Acorn" }, { name: "AI Engineer, Birch" }], [{ name: "AI Engineer, Acorn", filter: "countries", quote: "Lisbon" }], false]);
  assert.ok(!JSON.stringify(proposal).includes(acorn), "names, not ids");
  removeFromGroup(root, group, [acorn]);
  const outdated = (await search()).similar.proposal;
  assert.deepEqual([outdated.is_outdated, outdated.examples[0].name], [true, "AI Engineer, Acorn"]);

  const broken = await post("similar/save", { filters: { titles_include: [], limit: 5 }, proposed_at });
  assert.ok(broken.code === 400 && broken.body.violations.length > 0);
  assert.equal((await post("similar/save", { filters: {}, proposed_at: 7 })).code, 400);
  assert.ok((await search()).similar.proposal, "it is still there");
  const saved = await post("similar/save", { filters: { titles_include: ["AI Engineer", "ML Engineer"], limit: 5 }, proposed_at });
  assert.deepEqual([saved.code, saved.body.filters.titles_include.length], [200, 2]);
  const after = await search();
  assert.deepEqual([after.filters_from, after.filters.limit, after.similar.proposal, after.runs.length], ["examples", 5, null, 0]);
  await post("filters", { titles_include: ["Captain"], limit: 5 });
  assert.equal((await search()).filters_from, "filters");
});

test("a proposal that is another one now is neither saved nor discarded", async (t) => {
  const { add, post, propose, search } = await setUp(t);
  add("Acorn");
  const old = propose("2026-12-27T10:00:00.000Z");
  const current = propose("2026-12-27T11:00:00.000Z");
  const filters = { titles_include: ["AI Engineer"], limit: 5 };
  assert.deepEqual([(await post("similar/save", { filters, proposed_at: old })).code, (await post("similar/discard", { proposed_at: old })).code], [409, 409]);
  assert.equal((await search()).similar.proposal.proposed_at, current);
  await post("similar/discard", { proposed_at: current });
  assert.equal((await post("similar/discard", { proposed_at: current })).code, 200, "twice is once");
  assert.equal((await post("similar/save", { filters, proposed_at: current })).code, 409);
  assert.deepEqual([(await search()).filters, (await search()).filters_from], [null, null]);
});

test("the ranking compares with the vacancies of the group", async (t) => {
  const { root, group, add, ranking, search, withStore } = await setUp(t);
  const close = foundVacancy("Cedar", { title: "AI Engineer", description: `${TEXT} You also know Redis.` });
  const far = foundVacancy("Maple", { title: "Accountant", description: "You keep the books with SAP, Excel and Oracle." });
  withStore((store) => saveFoundToGroup(store, group, [far, close]));
  const none = await ranking();
  assert.deepEqual([none.by_similarity, none.examples, none.vacancies.map(({ similarity }: Loose) => similarity)], [null, [], [null, null]]);
  const { ranking_version } = (await search()).found;
  const acorn = add("Acorn");
  assert.notEqual((await search()).found.ranking_version, ranking_version);
  const { by_similarity, vacancies, examples } = await ranking();
  assert.deepEqual([by_similarity, examples.map(({ id }: Loose) => id)], [[close.id, far.id], [acorn]]);
  const { similarity } = vacancies.find(({ id }: Loose) => id === close.id);
  assert.deepEqual([similarity.example, similarity.shared_skills.includes("Python"), "score" in similarity], [acorn, true, false]);
  removeFromGroup(root, group, [acorn]);
  assert.equal((await ranking()).by_similarity, null);
});
