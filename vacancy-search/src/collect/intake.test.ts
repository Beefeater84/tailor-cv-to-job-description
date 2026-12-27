// The intake: from the pages of a source to the found list of a group.
// Cases:
// - a posting becomes a found vacancy with Markdown, countries and clean values; wrong optional values become null;
// - one opening in two cities is one vacancy, also with another spelling of the company and the title;
// - one opening with a title for each country is one vacancy with several places; other teams, and other openings with
//   the usual paragraphs of the company, stay apart;
// - another opening with the same name gets its own id, and each new posting goes to the vacancy with the most alike text;
// - ids of stored vacancies do not change with the order of later postings; a stored posting stays with its vacancy when
//   its title or text changes, and a posting with the old title still finds that vacancy;
// - two openings of a company that differ only between its usual paragraphs are kept apart, in any order of arrival, and
//   copies for other cities stay together; other titles show the usual paragraphs also when they are dropped or stored;
// - a URL and a website that `URL` accepts and the contract does not are repaired or left out;
// - texts are converted before the database is locked; a page that could not be stored can be stored again;
// - filters of `by_code` drop postings; unusable postings are skipped and do not stop the page;
// - a limit left to code counts only vacancies that are new to the group, also in a run that is continued;
// - counts: a vacancy is counted once in a run; a vacancy stored by an earlier run or another source is known;
// - a run that broke off keeps the stored pages, and continuing it gives the same counts;
// - a vacancy that only another group has is known and still added;
// - a company with many titles is named;
// - a page is stored as a whole or not at all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { foundVacancyId } from "../contract/index.ts";
import type { FilterName, FoundVacancy, RunCounts, SearchFilters } from "../contract/index.ts";
import { addRun, findPostingOwner, getFoundVacancy, getRun, listGroupFound, saveFoundToGroup, setMark, updateRun } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { emptyRoot, emptyStore, example, foundVacancy } from "../storage/testing.ts";
import { openIntake } from "./index.ts";
import type { CollectedPosting, Intake, SourcePage, VacancySource } from "./index.ts";
import { BILLING, BILLING_PORTO, MAPS, at, collected, runCounts, searchFilters } from "./testing.ts";

const DAY_1 = "2026-12-20T09:00:00.000Z";
const DAY_2 = "2026-12-21T09:00:00.000Z";

function intake(store: Store, { source = "linkedin", startedAt = DAY_1, runId = "", byCode = null as FilterName[] | null, filters = {} as Partial<SearchFilters> } = {}): Intake {
  return openIntake(store, { source, groupId: "group-a", runId: runId || `run-${startedAt}`, filters: searchFilters(filters), filterUse: { by_source: null, by_code: byCode, not_applied: null }, startedAt });
}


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
  assert.deepEqual(result, { counts: runCounts({ received: 1, new: 1, added: 1 }), skipped: [] });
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
  assert.deepEqual(counts, runCounts({ received: 2, new: 1, added: 1 }));
  assert.deepEqual(found(store).map(({ postings }) => postings.map(({ source_id }) => source_id)), [["1", "2"]]);
  // Another title is another vacancy, even with the same text.
  assert.equal(add(store, DAY_1, opening("3", BILLING, { title: "Senior Engineer" })).counts.new, 1);
});

test("one opening with a title for each country is one vacancy", (t) => {
  const store = emptyStore(t);
  const company = { ...collected("1").company, name: "Birch" };
  const inCountry = (country: string, salary: number, text = BILLING, title = "Staff Engineer, Billing A/B") =>
    opening(`${title} ${country}`, `${text}\n\nThis is a remote opportunity for people in ${country}.\n\nIn ${country}, the base salary is ${salary}.`, { title: `${title} | ${country} | Remote`, company, locations: [at(country)] });
  const { counts } = add(store, DAY_1, inCountry("Germany", 100), inCountry("Ireland", 110), inCountry("Spain", 90), inCountry("Sweden", 95), inCountry("Spain", 90, BILLING, "Staff Engineer, Search"));
  assert.deepEqual(counts, runCounts({ received: 5, new: 2, added: 2 }));
  assert.deepEqual(found(store).map(({ postings }) => postings.flatMap(({ locations }) => locations!.map(({ text }) => text))).sort((a, b) => b.length - a.length), [["Germany", "Ireland", "Spain", "Sweden"], ["Spain"]]);
  // The title is the one of the text that is shown.
  assert.ok(found(store).every(({ title, description }) => description.includes(`people in ${title.split(" | ")[1]}.`)));

  // Another team under the same title.
  add(store, DAY_2, inCountry("Italy", 100, MAPS));
  assert.equal(found(store).length, 3);
  // The usual paragraphs are found, although every country has a title of its own.
  const other = emptyStore(t);
  add(other, DAY_1, inCountry("Germany", 100, STORAGE), inCountry("Spain", 90, NETWORK), inCountry("Ireland", 90, STORAGE), inCountry("Spain", 1, `${USUAL}\n\nCook for all.`, "Cook"));
  assert.deepEqual(found(other).map(({ postings }) => postings.length).sort(), [1, 1, 2]);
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
  assert.deepEqual(counts, runCounts({ received: 2, known: 2 }));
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
  assert.deepEqual(counts, runCounts({ received: 9, new: 1, added: 1, dropped: 1, skipped: 7 }));
  assert.deepEqual(skipped.map(({ source_id }) => source_id), ["no-title", "no-company", "no-text", "no-url", "long"]);
  assert.match(skipped[2]!.reason, /description/);
  assert.equal(found(store).length, 1);
});

test("a limit left to code counts vacancies that are new to the group", (t) => {
  const store = emptyStore(t);
  const cooks = (...names: string[]): SourcePage => page(...names.map((name) => opening(name, "Cook lunch.", { title: `Cook ${name}` })));
  const run = (startedAt: string): ((answer: SourcePage) => RunCounts) => {
    const open = intake(store, { startedAt, byCode: ["limit"], filters: { limit: 2 } });
    return (answer) => open.add(answer, { now: new Date(startedAt) }).counts;
  };
  const names = (): string[] => found(store).map(({ title }) => title.slice(5)).sort();

  assert.deepEqual(run(DAY_1)(cooks("a", "b", "c", "d", "e")), runCounts({ received: 5, new: 2, added: 2, over_limit: 3 }));
  assert.deepEqual(names(), ["a", "b"]);

  // The next run gets past the known ones, and still updates them when the limit is reached.
  assert.deepEqual(run(DAY_2)(cooks("a", "c")), runCounts({ received: 2, new: 1, known: 1, added: 1 }));
  // It broke off after one of its two; continued, it adds only the other one.
  const continued = run(DAY_2);
  continued(cooks("a", "c"));
  assert.deepEqual(continued(cooks("d", "e", "b")), runCounts({ received: 5, new: 2, known: 2, added: 2, over_limit: 1 }));
  assert.deepEqual(names(), ["a", "b", "c", "d"]);

  // A vacancy that only another group has is new to this one.
  saveFoundToGroup(store, "group-b", [foundVacancy("Birch")]);
  const birch = collected("birch", { company: { ...collected("1").company, name: "Birch" } });
  const last = intake(store, { runId: "last", byCode: ["limit"], filters: { limit: 1 } });
  assert.deepEqual(last.add(page(birch, ...cooks("e").postings)).counts, runCounts({ received: 2, known: 1, added: 1, over_limit: 1 }));
});

test("a vacancy is counted once in a run", (t) => {
  const store = emptyStore(t);
  const run = intake(store);
  const now = new Date(DAY_1);
  run.add(page(opening("1", BILLING)), { now });
  assert.deepEqual(run.add(page(opening("2", BILLING_PORTO)), { now }).counts, runCounts({ received: 2, new: 1, added: 1 }));
  // Another source at the same time, and a later run.
  const board = intake(store, { source: "greenhouse", runId: "board" }).add(page(opening("1", BILLING), opening("2", MAPS)), { now });
  assert.deepEqual(board.counts, runCounts({ received: 2, new: 1, known: 1, added: 1 }));
  assert.equal(owner(store, "1", "greenhouse"), owner(store, "1"));
  assert.deepEqual(add(store, DAY_2, opening("1", BILLING), opening("3", MAPS)).counts, runCounts({ received: 2, known: 2 }));
});

test("a run that broke off is continued", async (t) => {
  const { open } = emptyRoot(t);
  const pages = [page(opening("1", BILLING), opening("cook", "Cook.", { title: "Cook" })), page(opening("2", MAPS), opening("3", BILLING_PORTO))];
  let paid = 0;
  const source: VacancySource = {
    name: "linkedin",
    isPaid: true,
    plan: () => Promise.resolve({ filter_use: { by_source: ["limit"], by_code: ["titles_include"], not_applied: null }, max_cost_usd: 1, max_results: 10 }),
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
  assert.deepEqual(getRun(second, "run-1")?.counts, runCounts({ received: 2, new: 1, added: 1, dropped: 1 }));
  const [{ id }] = found(second) as [FoundVacancy];
  setMark(second, "group-a", { found_vacancy_id: id, mark: "hidden", vacancy_id: null });
  await work(second);
  assert.deepEqual(getRun(second, "run-1")?.counts, runCounts({ received: 4, new: 2, added: 2, dropped: 1 }));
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

const USUAL = ["We build data tools for harbours of every size", "Our benefits are a pension, a gym and a bicycle", "We welcome everyone who wants to apply here", "Our office is open every day and has a garden"]
  .map((text, i) => `${text}. ${`Usual words number ${i} about life at the company and how we decide together. `.repeat(3)}`)
  .join("\n\n");
const team = (work: string): string => `${USUAL}\n\nYou will ${work}. ${Array.from({ length: 34 }, (_, i) => `${work.slice(0, 4)}${i}`).join(" ")}`;
const STORAGE = team("build the storage engine");
const NETWORK = team("keep our network running");

test("the usual paragraphs of a company do not make two openings one", (t) => {
  const others = ["Cook", "Pilot"].map((title) => opening(title, `${USUAL}\n\n${title} for the harbour.`, { title }));
  const all = [opening("storage", STORAGE), opening("network", NETWORK), opening("storage-porto", `Porto.\n\n${STORAGE}`), ...others];
  const parts = (store: Store): boolean[] => [owner(store, "storage") === owner(store, "network"), owner(store, "storage") === owner(store, "storage-porto")];
  for (const postings of [all, [...all].reverse(), [all[3]!, all[1]!, all[2]!, all[4]!, all[0]!]]) {
    const store = emptyStore(t);
    // The other titles do not pass the filter, and the source gives them all the same.
    intake(store, { byCode: ["titles_include"] }).add({ postings: postings.filter(({ title }) => title === "Engineer"), siblings: postings, skipped: 0 });
    assert.deepEqual(parts(store), [false, true]);
    assert.equal(found(store).length, 2);
  }

  // They come one by one, and the vacancies with the other titles are stored already.
  const store = emptyStore(t);
  for (const posting of [...others, ...all.slice(0, 3)]) intake(store).add(page(posting));
  assert.deepEqual(parts(store), [false, true]);
});

test("addresses that only the contract refuses do not lose the posting", (t) => {
  const store = emptyStore(t);
  const at = (id: string, url: string, website: string) => collected(id, { title: `Engineer ${id}`, url, company: { ...collected(id).company, website } });
  const { counts } = add(
    store,
    DAY_1,
    at("1", "https://jobs.example/a|b[1]?q=100%&x=[y]#a#b", "https://acorn.example/?a=|"),
    at("2", "https://jobs.example/%zz/caf\u00e9", "https://acorn.example/%"),
    at("3", "https://jobs.example/a%20b?x=1", "https://acorn.example"),
  );
  assert.equal(counts.new, 3);
  const byId = new Map(found(store).map(({ postings, company }) => [postings[0]!.source_id, [postings[0]!.url, company.website]]));
  assert.deepEqual(byId.get("1"), ["https://jobs.example/a%7Cb%5B1%5D?q=100%25&x=%5By%5D#a%23b", null]);
  assert.deepEqual(byId.get("2"), ["https://jobs.example/%25zz/caf%C3%A9", null]);
  assert.deepEqual(byId.get("3"), ["https://jobs.example/a%20b?x=1", "https://acorn.example/"]);
});

test("texts are converted before the database is locked", (t) => {
  const store = emptyStore(t);
  const locked: boolean[] = [];
  const text = {
    format: "text" as const,
    get value() {
      locked.push(store.db.isTransaction);
      return BILLING;
    },
  };
  const run = intake(store);
  const prepared = run.prepare(page(collected("1", { text }), collected("2", { text })));
  assert.throws(() => run.store(prepared, () => assert.fail("the disk is full")), /disk is full/);
  assert.equal(found(store).length, 0);
  assert.deepEqual(run.store(prepared).counts, runCounts({ received: 2, new: 1, added: 1 }));
  assert.ok(locked.length > 0 && !locked.includes(true));
});

test("a vacancy of another group is known and still added", (t) => {
  const store = emptyStore(t);
  add(store, DAY_1, opening("1", BILLING), opening("2", MAPS));
  const other = openIntake(store, { source: "linkedin", groupId: "group-b", runId: "run-b", filters: searchFilters(), filterUse: { by_source: null, by_code: null, not_applied: null }, startedAt: DAY_2 });
  assert.deepEqual(other.add(page(opening("1", BILLING), opening("2", MAPS))).counts, runCounts({ received: 2, known: 2, added: 2 }));
});

test("a company with many titles is named", (t) => {
  const run = intake(emptyStore(t));
  const birch = { ...collected("1").company, name: "Birch" };
  run.add(page(...["a", "b", "c"].map((id) => collected(id, { title: `Engineer ${id}` })), ...["d", "e", "f", "g"].map((id) => collected(id, { company: birch }))));
  // Many postings with one title are one role in many places.
  assert.equal(run.crowdingCompany(), null);
  run.add(page(collected("h", { title: "Engineer h" })));
  assert.deepEqual(run.crowdingCompany(), { name: "Acorn", postings: 4, of: 8 });
});
