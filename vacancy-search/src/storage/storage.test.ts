// The storage of the search in `search.sqlite`.
// Cases:
// - a new database is created with its folder, in WAL mode with foreign keys, and what is stored is there after opening again;
// - a database of an older version is migrated and keeps its data; a failed step leaves the database as it was;
// - data of version 4 goes to the group that has the id, and is dropped for a later group;
// - a migration that rebuilds a table keeps the rows that refer to it; broken references stop it; foreign keys are on after it;
// - a database of a newer version and a file that is not a database are refused and not changed;
// - saving a known vacancy merges it: postings, times, no value replaced by null, also when the older record comes later;
// - the merged vacancy names the posting its text came from, and is converted with the URL of that posting;
// - a posting of another vacancy is not moved: the save is refused as a whole and the owner can be asked for;
// - vacancies are found by the company and the title of any of their postings;
// - several steps are stored together or not at all;
// - records are checked before writing and after reading, and text is never run as SQL;
// - runs: add, update, list by group; a repeated or an unknown id is refused;
// - sources of a group: add, replace, remove, in the order they were added;
// - marks: new results never change a mark; a mark can be changed; listing by mark; an unknown vacancy or group id is refused;
// - results of a search are saved and added to a group in one step, all or none, with the run that added them;
// - removing a group removes its sources, marks and own vacancies; those of other groups stay, and its runs stay without a group;
// - assessments: kept per group and vacancy, replaced, checked, only for a vacancy of the group, removed with the group;
// - a database of version 5 gets the table for them and keeps its data;
// - a proposal of filters: one per group, checked, replaced, removed with the group; a database of version 6 gets the table and keeps its data;
// - two connections see each other's writes; a reader works during a write; a writer that waits too long gets a clear error;
// - several processes open a new database at once and write to it; only the warning about SQLite is hidden.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { ContractError, toVacancyContract } from "../contract/index.ts";
import type { FoundMark, SearchRun } from "../contract/index.ts";
import {
  StorageError,
  addRun,
  addToGroup,
  countAddedByRun,
  findPostingOwner,
  findSameName,
  getAssessment,
  getFoundVacancy,
  getGroupInstance,
  getGroupSearch,
  getProposal,
  getRun,
  isInGroup,
  listAssessments,
  listGroupFound,
  listRuns,
  openStore,
  removeGroup,
  removeGroupSource,
  removeProposal,
  saveAssessments,
  saveFoundToGroup,
  saveFoundVacancy,
  saveGroupSource,
  saveProposal,
  setGroupInstance,
  setMark,
  storeTogether,
  updateRun,
} from "./index.ts";
import type { StorageErrorCode, Store } from "./index.ts";
import { MIGRATIONS, migrate } from "./migrations.ts";
import { DatabaseSync } from "./sqlite.ts";
import { emptyRoot, emptyStore, example, foundVacancy, posting } from "./testing.ts";
import { transaction } from "./transaction.ts";

const NEW = { mark: "new", vacancy_id: null } as const;

function assertCode(code: StorageErrorCode, run: () => unknown, message = /./): void {
  assert.throws(run, (error) => {
    assert.ok(error instanceof StorageError, String(error));
    assert.equal(error.code, code);
    assert.match(error.message, message);
    return true;
  });
}

function version({ db }: Pick<Store, "db">): unknown {
  return db.prepare("PRAGMA user_version").get()?.user_version;
}

test("a new database is created and keeps what is stored", (t) => {
  const { root, open } = emptyRoot(t);
  const first = open();
  assert.equal(first.path, join(root, "search.sqlite"));
  assert.equal(version(first), MIGRATIONS.length);
  assert.equal(first.db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
  assert.equal(first.db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
  const vacancy = example("found-vacancy");
  assert.deepEqual(saveFoundVacancy(first, vacancy), { status: "new", vacancy });
  first.close();

  assert.deepEqual(getFoundVacancy(open(), vacancy.id), vacancy);

  const nested = join(root, "not", "there");
  openStore(nested).close();
  assert.ok(existsSync(join(nested, "search.sqlite")));
});

test("an older database is migrated and keeps its data", (t) => {
  const { root, open } = emptyRoot(t);
  // Version 0 is an empty file that SQLite made.
  const db = new DatabaseSync(join(root, "search.sqlite"));
  db.exec("PRAGMA user_version = 0; VACUUM");
  db.close();
  const store = open();
  assert.equal(version(store), MIGRATIONS.length);
  const { vacancy } = saveFoundVacancy(store, foundVacancy("Acorn"));

  const steps = [...MIGRATIONS, "ALTER TABLE run ADD COLUMN note TEXT", "UPDATE found_vacancy SET first_seen_at = 'changed'"];
  assert.throws(() => migrate(store.db, [...steps, "CREATE TABLE half (id TEXT); SELECT * FROM missing"]), /no such table: missing/);
  assert.equal(version(store), MIGRATIONS.length);
  assert.throws(() => store.db.prepare("SELECT note FROM run"), /no such column/);

  migrate(store.db, steps);
  migrate(store.db, steps);
  assert.equal(version(store), steps.length);
  assert.equal(store.db.prepare("SELECT first_seen_at FROM found_vacancy").get()?.first_seen_at, "changed");
  assert.deepEqual(getFoundVacancy(store, vacancy.id), vacancy);
});

test("data of an older version stays with its group", (t) => {
  const { root, open } = emptyRoot(t);
  const db = new DatabaseSync(join(root, "search.sqlite"));
  migrate(db, MIGRATIONS.slice(0, 4));
  const vacancy = foundVacancy("Acorn");
  const run = example("run");
  db.prepare("INSERT INTO found_vacancy (id, first_seen_at, record) VALUES (?, ?, ?)").run(vacancy.id, vacancy.first_seen_at, JSON.stringify(vacancy));
  db.prepare("INSERT INTO group_found (group_id, found_vacancy_id, mark) VALUES ('group-a', ?, 'new')").run(vacancy.id);
  db.prepare("INSERT INTO run (id, group_id, created_at, record) VALUES (?, 'group-a', ?, ?)").run(run.id, run.created_at, JSON.stringify(run));
  db.close();
  const store = open();
  const state = () => [getGroupInstance(store, "group-a"), listGroupFound(store, "group-a").length, listRuns(store, "group-a").length, listRuns(store, null).length];
  assert.deepEqual(state(), [null, 1, 1, 0]);
  setGroupInstance(store, "group-a", "2026-12-01T09:00:00.000Z");
  setGroupInstance(store, "group-a", "2026-12-01T09:00:00.000Z");
  assert.deepEqual(state(), ["2026-12-01T09:00:00.000Z", 1, 1, 0]);
  setGroupInstance(store, "group-a", "2026-12-02T09:00:00.000Z");
  assert.deepEqual(state(), ["2026-12-02T09:00:00.000Z", 0, 0, 1]);
  assert.equal(getFoundVacancy(store, vacancy.id), null);
  removeGroup(store, "group-a");
  assert.deepEqual(state(), [null, 0, 0, 1]);
});

test("a migration that rebuilds a table keeps the rows that refer to it", (t) => {
  const store = emptyStore(t);
  const { id } = saveFoundVacancy(store, foundVacancy("Acorn")).vacancy;
  addToGroup(store, "group-a", [id]);
  const foreignKeys = (): unknown => store.db.prepare("PRAGMA foreign_keys").get()?.foreign_keys;

  assert.throws(() => migrate(store.db, [...MIGRATIONS, "DELETE FROM found_vacancy"]), /would break references in: .*group_found/);
  assert.equal(foreignKeys(), 1);
  assert.equal(version(store), MIGRATIONS.length);
  assert.ok(getFoundVacancy(store, id));

  const rebuild = `
    CREATE TABLE rebuilt (id TEXT PRIMARY KEY, first_seen_at TEXT NOT NULL, record TEXT NOT NULL, note TEXT) STRICT;
    INSERT INTO rebuilt (id, first_seen_at, record) SELECT id, first_seen_at, record FROM found_vacancy;
    DROP TABLE found_vacancy;
    ALTER TABLE rebuilt RENAME TO found_vacancy;`;
  migrate(store.db, [...MIGRATIONS, rebuild]);
  assert.equal(foreignKeys(), 1);
  assert.equal(listGroupFound(store, "group-a").length, 1);
  assert.equal(findPostingOwner(store, "greenhouse", id), id);
  removeGroup(store, "group-a");
  assert.equal(findPostingOwner(store, "greenhouse", id), null, "the references work after the rebuild");
});

test("a newer database and another file are refused and not changed", (t) => {
  const { root } = emptyRoot(t);
  const path = join(root, "search.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE future (id TEXT); PRAGMA user_version = ${MIGRATIONS.length + 1}`);
  db.close();
  const before = readFileSync(path);
  assertCode("newer_version", () => openStore(root), new RegExp(`has version ${MIGRATIONS.length + 1}.*up to ${MIGRATIONS.length}\\.`));
  assert.ok(readFileSync(path).equals(before));

  const text = "This is a text file and not a database. ".repeat(50);
  writeFileSync(path, text);
  assertCode("not_a_database", () => openStore(root), /is not a SQLite database/);
  assert.equal(readFileSync(path, "utf8"), text);
});

test("a known vacancy is merged", (t) => {
  const store = emptyStore(t);
  const first = foundVacancy("Acorn", {
    seniority: "Senior",
    skills: ["React"],
    company: { name: "Acorn", website: "https://acorn.example", size: { min: 11, max: 50 }, industry: null, is_agency: null },
    postings: [posting("1", { published_on: "2026-12-01" }), posting("2")],
  });
  saveFoundVacancy(store, first);
  const second = foundVacancy("Acorn", {
    description: "We need TypeScript and tests.",
    skills: ["React", "Tests"],
    company: { name: "Acorn", website: null, size: { min: 51, max: null }, industry: "Software", is_agency: false },
    first_seen_at: "2026-12-20T09:00:00.000Z",
    last_seen_at: "2026-12-20T09:00:00.000Z",
    postings: [posting("1", { source: "lever" }), posting("1", { url: "https://jobs.example/moved", expires_on: "2027-01-01" })],
  });
  const expected = {
    ...second,
    description_posting: { source: "lever", source_id: "1" },
    seniority: "Senior",
    company: { name: "Acorn", website: "https://acorn.example", size: { min: 51, max: null }, industry: "Software", is_agency: false },
    first_seen_at: first.first_seen_at,
    postings: [
      posting("1", { url: "https://jobs.example/moved", published_on: "2026-12-01", expires_on: "2027-01-01" }),
      posting("2"),
      posting("1", { source: "lever" }),
    ],
  };
  assert.deepEqual(saveFoundVacancy(store, second), { status: "known", vacancy: expected });
  assert.deepEqual(getFoundVacancy(store, first.id), expected);

  // A run that finishes late brings an older record: it only fills what is missing.
  const late = foundVacancy("Acorn", {
    description: "Old text.",
    language: "en",
    first_seen_at: "2026-12-05T09:00:00.000Z",
    last_seen_at: "2026-12-15T09:00:00.000Z",
    postings: [posting("2", { url: "https://jobs.example/old", published_on: "2026-12-02" }), posting("1", { expires_on: "2026-12-31" })],
  });
  const [moved, , lever] = expected.postings;
  assert.deepEqual(saveFoundVacancy(store, late).vacancy, {
    ...expected,
    language: "en",
    first_seen_at: late.first_seen_at,
    postings: [moved, posting("2", { published_on: "2026-12-02" }), lever],
  });
});

test("the URL of a merged vacancy belongs to its text", (t) => {
  const store = emptyStore(t);
  const seen = (day: string): { first_seen_at: string; last_seen_at: string } => ({ first_seen_at: `${day}T09:00:00Z`, last_seen_at: `${day}T09:00:00Z` });
  const converted = (value: ReturnType<typeof foundVacancy>): string[] => {
    const { source_url, description } = toVacancyContract(saveFoundVacancy(store, value).vacancy);
    return [source_url, description];
  };
  converted(foundVacancy("Acorn", { ...seen("2026-12-10"), description: "Lisbon text.", postings: [posting("lisbon")] }));
  const madrid = foundVacancy("Acorn", { ...seen("2026-12-20"), description: "Madrid text.", postings: [posting("madrid")] });
  assert.deepEqual(converted(madrid), ["https://jobs.example/madrid", "Madrid text."]);
  const late = foundVacancy("Acorn", { ...seen("2026-12-15"), description: "Porto text.", postings: [posting("porto")] });
  assert.deepEqual(converted(late), ["https://jobs.example/madrid", "Madrid text."]);
});

test("a posting of another vacancy is not moved", (t) => {
  const store = emptyStore(t);
  const owner = saveFoundVacancy(store, foundVacancy("Acorn", { postings: [posting("1")] })).vacancy;
  const other = foundVacancy("Birch", { postings: [posting("2"), posting("1")] });
  assertCode("posting_taken", () => saveFoundVacancy(store, other), new RegExp(`"${other.id}" was not saved.*greenhouse 1 belongs to "${owner.id}"`));
  assert.equal(getFoundVacancy(store, other.id), null);
  assert.equal(findPostingOwner(store, "greenhouse", "2"), null);
  assert.equal(findPostingOwner(store, "greenhouse", "1"), owner.id);
  assert.deepEqual(getFoundVacancy(store, owner.id), owner);
});

test("vacancies are found by the name of any posting", (t) => {
  const store = emptyStore(t);
  const first = saveFoundVacancy(store, foundVacancy("Acorn")).vacancy;
  const second = saveFoundVacancy(store, foundVacancy("Acorn", { id: "acorn-other", postings: [posting("2")], first_seen_at: "2026-12-01T09:00:00Z" })).vacancy;
  assert.deepEqual(findSameName(store, "ACORN GmbH", "Engineer (m/w/d)"), [second.id, first.id]);
  assert.deepEqual(findSameName(store, "Birch", "Engineer"), []);

  saveFoundVacancy(store, { ...second, title: "Developer", postings: [posting("3")], description_posting: { source: "greenhouse", source_id: "3" } });
  assert.deepEqual(findSameName(store, "Acorn", "Developer"), [second.id]);
  assert.deepEqual(findSameName(store, "Acorn", "Engineer"), [second.id, first.id]);
  saveFoundVacancy(store, { ...first, title: "Developer" });
  assert.deepEqual(findSameName(store, "Acorn", "Engineer"), [second.id]);
});

test("several steps are stored together", (t) => {
  const store = emptyStore(t);
  assert.throws(
    () =>
      storeTogether(store, () => {
        saveFoundToGroup(store, "group-a", [foundVacancy("Acorn")]);
        assert.equal(listGroupFound(store, "group-a").length, 1);
        saveFoundToGroup(store, "group-a", [{}]);
      }),
    ContractError,
  );
  assert.equal(listGroupFound(store, "group-a").length, 0);
  assert.equal(storeTogether(store, () => saveFoundVacancy(store, foundVacancy("Acorn")).status), "new");
  assert.equal(listGroupFound(store, "group-a").length, 0);
});

test("records are checked before writing and after reading", (t) => {
  const store = emptyStore(t);
  assert.throws(() => saveFoundVacancy(store, { ...foundVacancy("Acorn"), postings: [] }), ContractError);
  // Without the check the first froze the record at its state, and the second was a RangeError.
  assert.throws(() => saveFoundVacancy(store, foundVacancy("Acorn", { last_seen_at: "2026-12-20T09:00:00+02" })), ContractError);
  assert.throws(() => saveFoundVacancy(store, foundVacancy("Acorn", { first_seen_at: "2026-06-30T23:59:60Z" })), ContractError);
  assert.throws(() => addRun(store, { ...example("run"), error: "x" }, null), ContractError);
  const source = example("group-search").sources![0]!;
  assert.throws(() => saveGroupSource(store, "group-a", { ...source, kind: "examples" } as never), ContractError);

  const { id } = saveFoundVacancy(store, foundVacancy("Acorn'); DROP TABLE run; --", { description: "'; DELETE FROM found_vacancy; --" })).vacancy;
  assert.equal(getFoundVacancy(store, id)?.description, "'; DELETE FROM found_vacancy; --");
  assert.deepEqual(listRuns(store, null), []);

  const setRecord = store.db.prepare("UPDATE found_vacancy SET record = ?");
  setRecord.run("{");
  assert.throws(() => getFoundVacancy(store, id), new RegExp(`^ContractError: Stored found vacancy "${id}" is invalid:\n- /: is not JSON`));
  setRecord.run(JSON.stringify({ ...foundVacancy("Acorn"), title: null }));
  assert.throws(() => getFoundVacancy(store, id), /- \/title: must be string/);
});

test("runs are added, updated and listed", (t) => {
  const store = emptyStore(t);
  const done = example("run");
  const queued: SearchRun = { ...done, state: "queued", source_run_id: null, started_at: null, finished_at: null, counts: null, cost_usd: null };
  addRun(store, queued, "group-a");
  // 10:00 at +02:00 is before 09:00 UTC, though it sorts later as text.
  addRun(store, { ...queued, id: "run-older", created_at: "2026-12-20T10:00:00+02:00" }, "group-a");
  addRun(store, { ...queued, id: "run-free" }, null);
  assertCode("exists", () => addRun(store, done, "group-b"));
  updateRun(store, done);
  assert.deepEqual(getRun(store, done.id), done);
  assert.deepEqual(listRuns(store, "group-a").map(({ id }) => id), [done.id, "run-older"]);
  assert.deepEqual(listRuns(store, null).map(({ id }) => id), ["run-free"]);
  assertCode("not_found", () => updateRun(store, { ...done, id: "run-unknown" }));
  assert.equal(getRun(store, "run-unknown"), null);
});

test("the sources of a group are kept in order", (t) => {
  const store = emptyStore(t);
  const [byFilters, byExamples] = example("group-search").sources!;
  assert.deepEqual(getGroupSearch(store, "group-a"), { schema_version: "1.0", group_id: "group-a", sources: null, found: null });
  saveGroupSource(store, "group-a", byFilters!);
  saveGroupSource(store, "group-a", byExamples!);
  saveGroupSource(store, "group-b", byFilters!);
  const changed = { ...byFilters!, filters: { ...byFilters!.filters, limit: 5 } };
  saveGroupSource(store, "group-a", changed);
  assert.deepEqual(getGroupSearch(store, "group-a").sources, [changed, byExamples]);
  removeGroupSource(store, "group-a", byFilters!.id);
  assert.deepEqual(getGroupSearch(store, "group-a").sources, [byExamples]);
  assert.deepEqual(getGroupSearch(store, "group-b").sources, [byFilters]);
  assertCode("not_found", () => removeGroupSource(store, "group-a", byFilters!.id));
});

test("marks are changed only on request", (t) => {
  const store = emptyStore(t);
  const [acorn, birch, cedar] = (["Acorn", "Birch", "Cedar"] as const).map(
    (name, i) => saveFoundVacancy(store, foundVacancy(name, { first_seen_at: `2026-12-0${i + 1}T09:00:00Z` })).vacancy,
  ) as [ReturnType<typeof foundVacancy>, ReturnType<typeof foundVacancy>, ReturnType<typeof foundVacancy>];
  assert.deepEqual(addToGroup(store, "group-a", [acorn.id, birch.id]), [acorn.id, birch.id]);
  addToGroup(store, "group-b", [acorn.id]);
  const taken: FoundMark = { found_vacancy_id: acorn.id, mark: "taken", vacancy_id: "acorn-engineer-0a1b2c3d4e" };
  setMark(store, "group-a", taken);
  setMark(store, "group-a", { found_vacancy_id: birch.id, mark: "hidden", vacancy_id: null });

  assert.deepEqual(addToGroup(store, "group-a", [acorn.id, birch.id, cedar.id, cedar.id]), [cedar.id]);
  assert.deepEqual(listGroupFound(store, "group-a"), [
    { mark: { found_vacancy_id: cedar.id, ...NEW }, vacancy: cedar },
    { mark: { found_vacancy_id: birch.id, mark: "hidden", vacancy_id: null }, vacancy: birch },
    { mark: taken, vacancy: acorn },
  ]);
  assert.deepEqual(listGroupFound(store, "group-a", "taken"), [{ mark: taken, vacancy: acorn }]);
  assert.deepEqual(getGroupSearch(store, "group-a").found?.[0], taken);
  assert.deepEqual(listGroupFound(store, "group-b").map(({ mark }) => mark), [{ found_vacancy_id: acorn.id, ...NEW }]);

  setMark(store, "group-a", { found_vacancy_id: acorn.id, ...NEW });
  assert.deepEqual(listGroupFound(store, "group-a", "taken"), []);
  assert.throws(() => setMark(store, "group-a", { ...taken, vacancy_id: null } as never), ContractError);
  assertCode("not_found", () => setMark(store, "group-b", { found_vacancy_id: birch.id, ...NEW }));
  for (const id of ["../group", "con", "nul", "com1"]) assertCode("invalid_id", () => addToGroup(store, id, [acorn.id]));
  assertCode("not_found", () => addToGroup(store, "group-c", [acorn.id, "unknown"]), /no found vacancy "unknown"/);
  assert.deepEqual(listGroupFound(store, "group-c"), [], "nothing of a refused list is added");
});

test("results are saved and added to a group in one step", (t) => {
  const store = emptyStore(t);
  const [acorn, birch, cedar] = [foundVacancy("Acorn"), foundVacancy("Birch"), foundVacancy("Cedar")];
  saveFoundToGroup(store, "group-b", [acorn]);
  const again = foundVacancy("Acorn", { postings: [posting("other")] });
  const { saved, added } = saveFoundToGroup(store, "group-a", [acorn, birch, again]);
  assert.deepEqual(saved.map(({ status }) => status), ["known", "new", "known"]);
  assert.deepEqual(added, [acorn.id, birch.id]);
  assert.deepEqual([isInGroup(store, "group-a", birch.id), isInGroup(store, "group-b", birch.id)], [true, false]);
  removeGroup(store, "group-b");
  assert.deepEqual(listGroupFound(store, "group-a").map(({ vacancy }) => vacancy.postings.length).sort(), [1, 2]);

  setMark(store, "group-a", { found_vacancy_id: birch.id, mark: "hidden", vacancy_id: null });
  assert.deepEqual(saveFoundToGroup(store, "group-a", [birch, foundVacancy("Elm")], "run-2").added, [foundVacancy("Elm").id]);
  assert.deepEqual([countAddedByRun(store, "group-a", "run-2"), countAddedByRun(store, "group-b", "run-2")], [1, 0]);
  assert.equal(listGroupFound(store, "group-a", "hidden").length, 1);

  const thief = foundVacancy("Dune", { postings: [posting("other")] });
  assertCode("posting_taken", () => saveFoundToGroup(store, "group-a", [cedar, thief]));
  assert.throws(() => saveFoundToGroup(store, "group-a", [cedar, { ...thief, title: null }]), ContractError);
  assert.equal(getFoundVacancy(store, cedar.id), null, "nothing of a refused list is saved");
});

test("removing a group keeps what other groups use", (t) => {
  const store = emptyStore(t);
  const [own, shared, ungrouped] = ["Acorn", "Birch", "Cedar"].map((name) => saveFoundVacancy(store, foundVacancy(name)).vacancy.id) as [string, string, string];
  const source = example("group-search").sources![0]!;
  for (const group of ["group-a", "group-b"]) {
    saveGroupSource(store, group, source);
    addRun(store, { ...example("run"), id: `run-${group}` }, group);
    addToGroup(store, group, [shared]);
  }
  addToGroup(store, "group-a", [own]);
  const other = getGroupSearch(store, "group-b");

  removeGroup(store, "group-a");
  assert.deepEqual(getGroupSearch(store, "group-a"), { schema_version: "1.0", group_id: "group-a", sources: null, found: null });
  assert.deepEqual(listRuns(store, "group-a"), []);
  assert.deepEqual(listRuns(store, null), [{ ...example("run"), id: "run-group-a" }], "a run is the record of what was spent");
  assert.equal(getFoundVacancy(store, own), null);
  assert.equal(findPostingOwner(store, "greenhouse", own), null);
  assert.deepEqual(getGroupSearch(store, "group-b"), other);
  assert.equal(listRuns(store, "group-b").length, 1);
  assert.equal(listGroupFound(store, "group-b").length, 1);
  assert.ok(getFoundVacancy(store, ungrouped), "a vacancy that was in no group is not of this group");
  removeGroup(store, "group-a");
});

test("assessments belong to a vacancy of a group and go with the group", (t) => {
  const store = emptyStore(t);
  const [acorn, birch] = [foundVacancy("Acorn"), foundVacancy("Birch")];
  saveFoundToGroup(store, "group-a", [acorn, birch]);
  saveFoundToGroup(store, "group-b", [acorn]);
  const made = { ...example("assessment"), found_vacancy_id: acorn.id };
  saveAssessments(store, "group-a", [{ ...made, fit: "poor" }, { ...made, found_vacancy_id: birch.id }]);
  saveAssessments(store, "group-a", [made]);
  saveAssessments(store, "group-b", [made]);
  assert.deepEqual(getAssessment(store, "group-a", acorn.id), made);
  assert.equal(listAssessments(store, "group-a").length, 2);
  assert.deepEqual(listAssessments(store, "group-c"), []);

  assertCode("not_found", () => saveAssessments(store, "group-b", [{ ...made, fit: "poor" }, { ...made, found_vacancy_id: birch.id }]), /no found vacancy/);
  assert.throws(() => saveAssessments(store, "group-b", [{ ...made, fit: "poor" }, { ...made, reason: " " }]), ContractError);
  assert.deepEqual(listAssessments(store, "group-b"), [made], "nothing of a refused list is saved");
  saveFoundVacancy(store, { ...acorn, description: "New text.", last_seen_at: "2026-12-20T09:00:00Z" });
  assert.deepEqual(getAssessment(store, "group-a", acorn.id), made, "it is outdated, and still there");

  removeGroup(store, "group-a");
  assert.deepEqual(listAssessments(store, "group-a"), []);
  assert.deepEqual(listAssessments(store, "group-b"), [made]);
  saveFoundToGroup(store, "group-a", [acorn]);
  assert.equal(getAssessment(store, "group-a", acorn.id), null, "a later group with the id starts anew");
});

test("a database of version 5 is migrated and keeps its data", (t) => {
  const { root, open } = emptyRoot(t);
  const db = new DatabaseSync(join(root, "search.sqlite"));
  migrate(db, MIGRATIONS.slice(0, 5));
  assert.equal(version({ db }), 5);
  const vacancy = foundVacancy("Acorn");
  db.prepare("INSERT INTO found_vacancy (id, first_seen_at, record) VALUES (?, ?, ?)").run(vacancy.id, vacancy.first_seen_at, JSON.stringify(vacancy));
  db.prepare("INSERT INTO group_found (group_id, found_vacancy_id, mark) VALUES ('group-a', ?, 'hidden')").run(vacancy.id);
  db.prepare("INSERT INTO group_instance (group_id, created_at) VALUES ('group-a', '2026-12-01T09:00:00.000Z')").run();
  db.close();
  const store = open();
  assert.equal(version(store), MIGRATIONS.length);
  assert.deepEqual(listGroupFound(store, "group-a"), [{ mark: { found_vacancy_id: vacancy.id, mark: "hidden", vacancy_id: null }, vacancy }]);
  assert.equal(getGroupInstance(store, "group-a"), "2026-12-01T09:00:00.000Z");
  assert.deepEqual(listAssessments(store, "group-a"), []);
  saveAssessments(store, "group-a", [{ ...example("assessment"), found_vacancy_id: vacancy.id }]);
  assert.equal(listAssessments(store, "group-a").length, 1);
});

test("a proposal of filters is kept for its group", (t) => {
  const { root, open } = emptyRoot(t);
  const db = new DatabaseSync(join(root, "search.sqlite"));
  migrate(db, MIGRATIONS.slice(0, 6));
  const source = example("group-search").sources![0]!;
  db.prepare("INSERT INTO group_source (group_id, id, record) VALUES ('group-a', ?, ?)").run(source.id, JSON.stringify(source));
  db.close();
  const store = open();
  assert.deepEqual(getGroupSearch(store, "group-a").sources, [source], "the filters of before are there");
  assert.equal(getProposal(store, "group-a"), null);

  const proposal = example("proposal");
  saveProposal(store, "group-a", proposal);
  assert.deepEqual([getProposal(store, "group-a"), getProposal(store, "group-b")], [proposal, null]);
  assert.deepEqual(getGroupSearch(store, "group-a").sources, [source], "a proposal changes no filters");
  assert.throws(() => saveProposal(store, "group-a", { ...proposal, summary: "" }), ContractError);
  saveProposal(store, "group-a", { ...proposal, summary: "Another one." });
  assert.equal(getProposal(store, "group-a")?.summary, "Another one.");
  saveProposal(store, "group-b", proposal);
  assert.deepEqual([removeProposal(store, "group-b"), removeProposal(store, "group-b")], [true, false]);
  removeGroup(store, "group-a");
  assert.equal(getProposal(store, "group-a"), null);
});

test("two connections work at once", (t) => {
  const { open } = emptyRoot(t);
  const [one, two] = [open(), open()];
  const { vacancy } = saveFoundVacancy(one, foundVacancy("Acorn"));
  assert.equal(saveFoundVacancy(two, foundVacancy("Acorn", { postings: [posting("other")] })).vacancy.postings.length, 2);
  assert.equal(getFoundVacancy(one, vacancy.id)?.postings.length, 2);

  two.db.exec("PRAGMA busy_timeout = 20");
  transaction(one.db, "IMMEDIATE", () => {
    one.db.exec("DELETE FROM found_vacancy");
    assert.ok(getFoundVacancy(two, vacancy.id), "a reader sees the state before the write");
    assertCode("locked", () => saveFoundVacancy(two, foundVacancy("Birch")), /Another program is writing/);
    assertCode("locked", () => addRun(two, example("run"), null));
  });
  assert.equal(getFoundVacancy(two, vacancy.id), null);
  assert.equal(saveFoundVacancy(two, foundVacancy("Birch")).status, "new");
});

test("several processes open a new database and write to it", async (t) => {
  const { root, open } = emptyRoot(t);
  const url = (file: string): string => JSON.stringify(new URL(file, import.meta.url).href);
  const script = `
    const { openStore, saveFoundToGroup } = await import(${url("./index.ts")});
    const { foundVacancy, posting } = await import(${url("./testing.ts")});
    const [root, name] = process.argv.slice(1);
    const store = openStore(root);
    for (let i = 0; i < 10; i++) {
      saveFoundToGroup(store, "group-a", [foundVacancy("Acorn", { postings: [posting(name + "-" + i)] })]);
    }
    store.close();
    process.emitWarning("Another feature", "ExperimentalWarning");
  `;
  const args = ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", script, root];
  const results = await Promise.all(["p1", "p2", "p3"].map((name) => promisify(execFile)(process.execPath, [...args, name])));
  for (const { stderr } of results) {
    assert.match(stderr, /ExperimentalWarning: Another feature/);
    assert.doesNotMatch(stderr, /SQLite/);
  }
  const [found, ...others] = listGroupFound(open(), "group-a");
  assert.equal(found?.vacancy.postings.length, 30);
  assert.deepEqual(others, []);
});
