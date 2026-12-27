// The intake: from the pages of a source to the found list of a group.
// Cases:
// - a posting becomes a found vacancy with Markdown, countries and clean values; wrong optional values become null;
// - one opening in two cities is one vacancy, also with another spelling of the company and the title;
// - another opening with the same name gets its own id, and each new posting goes to the vacancy with the most alike text;
// - ids of stored vacancies do not change with the order of later postings; a stored posting stays with its vacancy when
//   its title or text changes, and a posting with the old title still finds that vacancy;
// - filters of `by_code` drop postings; unusable postings are skipped and do not stop the page;
// - a limit left to code counts only vacancies that are new to the group, also in a run that is continued;
// - counts: a vacancy is counted once in a run; a vacancy stored by an earlier run or another source is known;
// - a run that broke off keeps the stored pages, and continuing it gives the same counts;
// - a page is stored as a whole or not at all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { foundVacancyId } from "../contract/index.ts";
import type { FilterName, FoundVacancy, SearchFilters } from "../contract/index.ts";
import { addRun, findPostingOwner, getFoundVacancy, getRun, listGroupFound, saveFoundToGroup, setMark, updateRun } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { emptyRoot, emptyStore, example, foundVacancy } from "../storage/testing.ts";
import { openIntake } from "./index.ts";
import type { CollectedPosting, Intake, SourcePage, VacancySource } from "./index.ts";
import { BILLING, BILLING_PORTO, MAPS, at, collected, searchFilters } from "./testing.ts";

const DAY_1 = "2026-12-20T09:00:00.000Z";
const DAY_2 = "2026-12-21T09:00:00.000Z";

function intake(store: Store, { source = "linkedin", startedAt = DAY_1, runId = "", byCode = null as FilterName[] | null, filters = {} as Partial<SearchFilters> } = {}): Intake {
  return openIntake(store, { source, groupId: "group-a", runId: runId || `run-${startedAt}`, filters: searchFilters(filters), filterUse: { by_source: null, by_code: byCode, not_applied: null }, startedAt });
}

type IntakeCounts = ReturnType<Intake["add"]>["counts"];

const page = (...postings: CollectedPosting[]): SourcePage => ({ postings, skipped: 0 });
const opening = (id: string, value: string, change: Partial<CollectedPosting> = {}): CollectedPosting => collected(id, { text: { format: "text", value }, ...change });
const found = (store: Store): FoundVacancy[] => listGroupFound(store, "group-a").map(({ vacancy }) => vacancy);
const owner = (store: Store, id: string, source = "linkedin"): string | null => findPostingOwner(store, source, id);

/** Stores postings in one run. */
function add(store: Store, startedAt: string, ...postings: CollectedPosting[]): ReturnType<Intake["add"]> {
  return intake(store, { startedAt }).add(page(...postings), { now: new Date(startedAt) });
}

test("a posting becomes a found vacancy", (t) => {
  const store = emptyStore(t);
  const result = add(store, DAY_1, {
    ...collected("42"),
    title: "  Engineer\n (Maps) ",
    company: { name: "Acorn", website: "javascript:alert(1)", size: { min: 50, max: 10 }, industry: " ", is_agency: null },
    text: { format: "html", value: "<h2>You bring</h2><ul><li>React</li></ul>" },
    locations: [at("Berlin, Germany"), at("Remote, EU"), at("Lisbon", "UK"), at(" "), at("Berlin, Germany")],
    language: "English",
    salary: { min: 1, max: 2, currency: "euro", period: "year" },
    skills: ["React", " React ", ""],
    published_on: "2026-02-31",
    expires_on: "2027-01-31",
  });
  assert.deepEqual(result, { counts: { received: 1, new: 1, known: 0, dropped: 0 }, skipped: [] });
  assert.deepEqual(found(store), [
    {
      schema_version: "1.0",
      id: foundVacancyId("Acorn", "Engineer (Maps)"),
      title: "Engineer (Maps)",
      company: { name: "Acorn", website: null, size: null, industry: null, is_agency: null },
      description: "### You bring\n\n- React",
      description_posting: { source: "linkedin", source_id: "42" },
      language: null,
      work_format: null,
      seniority: null,
      years_of_experience: null,
      salary: null,
      skills: ["React"],
      first_seen_at: DAY_1,
      last_seen_at: DAY_1,
      postings: [
        {
          source: "linkedin",
          source_id: "42",
          url: "https://jobs.example/42",
          locations: [
            { text: "Berlin, Germany", city: null, country: "DE" },
            { text: "Remote, EU", city: null, country: null },
            { text: "Lisbon", city: null, country: "GB" },
          ],
          published_on: null,
          expires_on: "2027-01-31",
        },
      ],
    },
  ]);
});

test("one opening in two cities is one vacancy", (t) => {
  const store = emptyStore(t);
  const { counts } = add(
    store,
    DAY_1,
    opening("1", BILLING, { title: "Engineer (m/w/d)" }),
    opening("2", BILLING_PORTO, { title: "ENGINEER", company: { ...collected("2").company, name: "Acorn GmbH" } }),
  );
  assert.deepEqual(counts, { received: 2, new: 1, known: 0, dropped: 0 });
  assert.deepEqual(found(store).map(({ postings }) => postings.map(({ source_id }) => source_id)), [["1", "2"]]);
  // Another title is another vacancy, even with the same text.
  assert.equal(add(store, DAY_1, opening("3", BILLING, { title: "Senior Engineer" })).counts.new, 1);
});

test("another opening with the same name gets its own id", (t) => {
  const store = emptyStore(t);
  add(store, DAY_1, opening("bill", BILLING), opening("map", MAPS), opening("bill-porto", BILLING_PORTO));
  const billing = owner(store, "bill")!;
  const maps = owner(store, "map")!;
  assert.equal(billing, foundVacancyId("Acorn", "Engineer"));
  assert.notEqual(maps, billing);
  assert.equal(owner(store, "bill-porto"), billing);

  // The other way round, and with new postings first.
  add(store, DAY_2, opening("map-porto", `Porto. ${MAPS}`), opening("map", MAPS), opening("bill-oslo", `Oslo. ${BILLING}`), opening("bill", BILLING));
  assert.deepEqual(["bill", "bill-oslo", "map", "map-porto"].map((id) => owner(store, id)), [billing, billing, maps, maps]);
  assert.equal(found(store).length, 2);
});

test("a stored posting stays with its vacancy", (t) => {
  const store = emptyStore(t);
  add(store, DAY_1, opening("bill", BILLING), opening("map", MAPS));
  const [billing, maps] = [owner(store, "bill")!, owner(store, "map")!];

  const { counts } = add(store, DAY_2, opening("bill", BILLING, { title: "Billing Engineer" }), opening("map", "A new and very short text."));
  assert.deepEqual(counts, { received: 2, new: 0, known: 2, dropped: 0 });
  assert.deepEqual([owner(store, "bill"), owner(store, "map")], [billing, maps]);
  assert.equal(getFoundVacancy(store, billing)?.title, "Billing Engineer");

  add(store, DAY_2, opening("old-title", BILLING_PORTO), opening("new-title", BILLING_PORTO, { title: "Billing engineer" }));
  assert.deepEqual([owner(store, "old-title"), owner(store, "new-title")], [billing, billing]);
  // The id made from the name is in use by a vacancy that has another title now.
  add(store, DAY_2, opening("other", "Cook lunch for the whole harbour team, five days a week."));
  assert.ok(![billing, maps, null].includes(owner(store, "other")));
});

test("filters drop postings and unusable postings are skipped", (t) => {
  const store = emptyStore(t);
  const { counts, skipped } = intake(store, { byCode: ["countries"], filters: { countries: ["PT"] } }).add({
    postings: [
      collected("berlin", { locations: [at("Berlin")] }),
      collected("lisbon", { locations: [at("Lisbon")] }),
      collected("no-title", { title: " " }),
      collected("no-company", { company: { ...collected("1").company, name: "" } }),
      collected("no-text", { text: { format: "html", value: " " } }),
      collected("no-url", { url: "jobs" }),
      collected("long", { text: { format: "text", value: "a ".repeat(200_000) } }),
    ],
    skipped: 2,
  });
  assert.deepEqual(counts, { received: 9, new: 1, known: 0, dropped: 1 });
  assert.deepEqual(skipped.map(({ source_id }) => source_id), ["no-title", "no-company", "no-text", "no-url", "long"]);
  assert.match(skipped[2]!.reason, /description/);
  assert.equal(found(store).length, 1);
});

test("a limit left to code counts vacancies that are new to the group", (t) => {
  const store = emptyStore(t);
  const cooks = (...names: string[]): SourcePage => page(...names.map((name) => opening(name, "Cook lunch.", { title: `Cook ${name}` })));
  const run = (startedAt: string): ((answer: SourcePage) => IntakeCounts) => {
    const open = intake(store, { startedAt, byCode: ["limit"], filters: { limit: 2 } });
    return (answer) => open.add(answer, { now: new Date(startedAt) }).counts;
  };
  const names = (): string[] => found(store).map(({ title }) => title.slice(5)).sort();

  assert.deepEqual(run(DAY_1)(cooks("a", "b", "c", "d", "e")), { received: 5, new: 2, known: 0, dropped: 3 });
  assert.deepEqual(names(), ["a", "b"]);

  // The next run gets past the known ones, and still updates them when the limit is reached.
  assert.deepEqual(run(DAY_2)(cooks("a", "c")), { received: 2, new: 1, known: 1, dropped: 0 });
  // It broke off after one of its two; continued, it adds only the other one.
  const continued = run(DAY_2);
  continued(cooks("a", "c"));
  assert.deepEqual(continued(cooks("d", "e", "b")), { received: 5, new: 2, known: 2, dropped: 1 });
  assert.deepEqual(names(), ["a", "b", "c", "d"]);

  // A vacancy that only another group has is new to this one.
  saveFoundToGroup(store, "group-b", [foundVacancy("Birch")]);
  const birch = collected("birch", { company: { ...collected("1").company, name: "Birch" } });
  const last = intake(store, { runId: "last", byCode: ["limit"], filters: { limit: 1 } });
  assert.deepEqual(last.add(page(birch, ...cooks("e").postings)).counts.dropped, 1);
});

test("a vacancy is counted once in a run", (t) => {
  const store = emptyStore(t);
  const run = intake(store);
  const now = new Date(DAY_1);
  run.add(page(opening("1", BILLING)), { now });
  assert.deepEqual(run.add(page(opening("2", BILLING_PORTO)), { now }).counts, { received: 2, new: 1, known: 0, dropped: 0 });
  // Another source at the same time, and a later run.
  const board = intake(store, { source: "greenhouse" }).add(page(opening("1", BILLING), opening("2", MAPS)), { now });
  assert.deepEqual(board.counts, { received: 2, new: 1, known: 1, dropped: 0 });
  assert.equal(owner(store, "1", "greenhouse"), owner(store, "1"));
  assert.deepEqual(add(store, DAY_2, opening("1", BILLING), opening("3", MAPS)).counts, { received: 2, new: 0, known: 2, dropped: 0 });
});

test("a run that broke off is continued", async (t) => {
  const { open } = emptyRoot(t);
  const pages = [page(opening("1", BILLING), opening("cook", "Cook.", { title: "Cook" })), page(opening("2", MAPS), opening("3", BILLING_PORTO))];
  let paid = 0;
  const source: VacancySource = {
    name: "linkedin",
    isPaid: true,
    plan: () => Promise.resolve({ filter_use: { by_source: ["limit"], by_code: ["titles_include"], not_applied: null }, max_cost_usd: 1 }),
    async *collect({ source_run_id, report }) {
      if (source_run_id === null) {
        paid++;
        report({ source_run_id: "remote-1" });
      }
      yield pages[0]!;
      if (source_run_id === null) throw new Error("The connection broke");
      yield pages[1]!;
    },
  };
  const filters = searchFilters();
  const request = { filters, since: null };
  const plan = await source.plan(request);
  const work = async (store: Store): Promise<void> => {
    const stored = getRun(store, "run-1")!;
    const run = openIntake(store, { source: source.name, groupId: "group-a", runId: stored.id, filters, filterUse: plan.filter_use, startedAt: DAY_1 });
    const report = ({ source_run_id }: { source_run_id?: string }): void => {
      if (source_run_id) updateRun(store, { ...getRun(store, "run-1"), source_run_id });
    };
    for await (const answer of source.collect({ ...request, plan, source_run_id: stored.source_run_id, report, signal: new AbortController().signal })) {
      updateRun(store, { ...getRun(store, "run-1"), counts: run.add(answer).counts });
    }
  };

  const first = open();
  const { filter_use } = plan;
  addRun(first, { ...example("run"), id: "run-1", source_run_id: null, filters, filter_use, state: "running", created_at: DAY_1, started_at: DAY_1, finished_at: null, counts: null, cost_usd: null }, "group-a");
  await assert.rejects(work(first), /connection broke/);
  first.close();

  const second = open();
  assert.deepEqual(getRun(second, "run-1")?.counts, { received: 2, new: 1, known: 0, dropped: 1 });
  const [{ id }] = found(second) as [FoundVacancy];
  setMark(second, "group-a", { found_vacancy_id: id, mark: "hidden", vacancy_id: null });
  await work(second);
  assert.deepEqual(getRun(second, "run-1")?.counts, { received: 4, new: 2, known: 0, dropped: 1 });
  assert.equal(found(second).length, 2);
  assert.equal(listGroupFound(second, "group-a", "hidden")[0]?.vacancy.id, id);
  assert.equal(paid, 1);
});

test("a page is stored as a whole or not at all", (t) => {
  const store = emptyStore(t);
  store.db.exec("CREATE TRIGGER stop BEFORE INSERT ON posting WHEN NEW.source_id = 'bad' BEGIN SELECT RAISE(ABORT, 'disk'); END");
  const run = intake(store);
  run.add(page(opening("1", BILLING)));
  assert.throws(() => run.add(page(opening("2", MAPS), opening("bad", BILLING_PORTO))), /disk/);
  assert.deepEqual([owner(store, "1") !== null, owner(store, "2"), found(store).length], [true, null, 1]);
});
