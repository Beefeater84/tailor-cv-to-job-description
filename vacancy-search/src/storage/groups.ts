// What a group searches for and how its found vacancies are marked. The vacancies of a group are only in its
// `group.json`: nothing here reads or changes that file.
import { SEARCH_VERSION, validateFoundMark, validateFoundVacancy, validateGroupSearch } from "../contract/index.ts";
import type { FoundMark, FoundVacancy, GroupSearch, GroupSource } from "../contract/index.ts";
import { StorageError } from "./error.ts";
import { parseFoundVacancy, writeFoundVacancy } from "./found.ts";
import type { SavedFoundVacancy } from "./found.ts";
import { checkGroupId } from "./ids.ts";
import { readRecord } from "./store.ts";
import type { Store } from "./store.ts";
import { explainBusy, transaction } from "./transaction.ts";

function orNull<T>(list: T[]): T[] | null {
  return list.length > 0 ? list : null;
}

function parseMark(groupId: string, { found_vacancy_id, mark, vacancy_id }: Record<string, unknown>): FoundMark {
  const name = `Stored mark of "${String(found_vacancy_id)}" in "${groupId}"`;
  return readRecord(name, JSON.stringify({ found_vacancy_id, mark, vacancy_id }), validateFoundMark);
}

/** The sources and marks of a group. A group nothing is stored about has none. */
export function getGroupSearch(store: Store, groupId: string): GroupSearch {
  checkGroupId(groupId);
  const { sources, found } = transaction(store.db, "DEFERRED", () => ({
    sources: store.db.prepare("SELECT id, record FROM group_source WHERE group_id = ? ORDER BY position").all(groupId),
    found: store.db
      .prepare("SELECT found_vacancy_id, mark, vacancy_id FROM group_found WHERE group_id = ? ORDER BY found_vacancy_id")
      .all(groupId),
  }));
  return validateGroupSearch({
    schema_version: SEARCH_VERSION,
    group_id: groupId,
    sources: orNull(sources.map(({ id, record }) => readRecord(`Stored source "${String(id)}" of "${groupId}"`, record, (value) => value))),
    found: orNull(found.map((row) => parseMark(groupId, row))),
  });
}

/** Adds a source to a group, or replaces the one with its id. */
export function saveGroupSource(store: Store, groupId: string, source: GroupSource): void {
  checkGroupId(groupId);
  validateGroupSearch({ schema_version: SEARCH_VERSION, group_id: groupId, sources: [source], found: null });
  explainBusy(() =>
    store.db
      .prepare(
        `INSERT INTO group_source (group_id, id, record) VALUES (?, ?, ?)
         ON CONFLICT (group_id, id) DO UPDATE SET record = excluded.record`,
      )
      .run(groupId, source.id, JSON.stringify(source)),
  );
}

/** Removes a source from a group. What was found through it stays. */
export function removeGroupSource(store: Store, groupId: string, sourceId: string): void {
  const { changes } = explainBusy(() => store.db.prepare("DELETE FROM group_source WHERE group_id = ? AND id = ?").run(groupId, sourceId));
  if (changes === 0) throw new StorageError("not_found", `The group "${groupId}" has no source "${sourceId}"`);
}

function insertAsNew({ db }: Store, groupId: string, foundVacancyIds: string[], runId: string | null = null): string[] {
  const add = db.prepare("INSERT INTO group_found (group_id, found_vacancy_id, mark, added_by_run) VALUES (?, ?, 'new', ?) ON CONFLICT DO NOTHING");
  return foundVacancyIds.filter((id) => add.run(groupId, id, runId).changes > 0);
}

/**
 * Adds stored vacancies to a group as `new`; one that is already there keeps its mark. Returns the ids that were added.
 * For the results of a search use `saveFoundToGroup`.
 */
export function addToGroup(store: Store, groupId: string, foundVacancyIds: string[]): string[] {
  checkGroupId(groupId);
  return transaction(store.db, "IMMEDIATE", () => {
    const exists = store.db.prepare("SELECT 1 FROM found_vacancy WHERE id = ?");
    for (const id of foundVacancyIds) {
      if (!exists.get(id)) throw new StorageError("not_found", `There is no found vacancy "${id}"`);
    }
    return insertAsNew(store, groupId, foundVacancyIds);
  });
}

export interface SavedToGroup {
  /** One for each given vacancy, in their order. */
  saved: SavedFoundVacancy[];
  /** The ids that were not in the group before. */
  added: string[];
}

/**
 * Saves found vacancies like `saveFoundVacancy` and adds them to a group like `addToGroup`, all or none. In one step,
 * because the removal of another group could delete a known vacancy between the two. `runId` is the run that found them.
 */
export function saveFoundToGroup(store: Store, groupId: string, values: unknown[], runId: string | null = null): SavedToGroup {
  checkGroupId(groupId);
  const vacancies = values.map((value) => validateFoundVacancy(value));
  return transaction(store.db, "IMMEDIATE", () => ({
    saved: vacancies.map((vacancy) => writeFoundVacancy(store, vacancy)),
    added: insertAsNew(store, groupId, vacancies.map(({ id }) => id), runId),
  }));
}

/** Whether the found list of the group has this vacancy, with any mark. */
export function isInGroup(store: Store, groupId: string, foundVacancyId: string): boolean {
  return store.db.prepare("SELECT 1 FROM group_found WHERE group_id = ? AND found_vacancy_id = ?").get(groupId, foundVacancyId) !== undefined;
}

/** How many vacancies this run has added to the found list of the group. */
export function countAddedByRun(store: Store, groupId: string, runId: string): number {
  return Number(store.db.prepare("SELECT count(*) AS n FROM group_found WHERE group_id = ? AND added_by_run = ?").get(groupId, runId)?.n);
}

/** Whether this run added the vacancy to the found list of the group. */
export function isAddedByRun(store: Store, groupId: string, foundVacancyId: string, runId: string): boolean {
  return store.db.prepare("SELECT 1 FROM group_found WHERE group_id = ? AND found_vacancy_id = ? AND added_by_run = ?").get(groupId, foundVacancyId, runId) !== undefined;
}

/** Changes the mark of a found vacancy that is in the group. */
export function setMark(store: Store, groupId: string, value: FoundMark): void {
  const { found_vacancy_id, mark, vacancy_id } = validateFoundMark(value);
  const { changes } = explainBusy(() =>
    store.db
      .prepare("UPDATE group_found SET mark = ?, vacancy_id = ? WHERE group_id = ? AND found_vacancy_id = ?")
      .run(mark, vacancy_id, groupId, found_vacancy_id),
  );
  if (changes === 0) throw new StorageError("not_found", `The group "${groupId}" has no found vacancy "${found_vacancy_id}"`);
}

export interface MarkedVacancy {
  mark: FoundMark;
  vacancy: FoundVacancy;
}

/** The found vacancies of a group with this mark, or with any; the ones first seen last come first. */
export function listGroupFound(store: Store, groupId: string, mark: FoundMark["mark"] | null = null): MarkedVacancy[] {
  return store.db
    .prepare(
      `SELECT g.found_vacancy_id, g.mark, g.vacancy_id, v.record
       FROM group_found g JOIN found_vacancy v ON v.id = g.found_vacancy_id
       WHERE g.group_id = :group AND (:mark IS NULL OR g.mark = :mark)
       ORDER BY v.first_seen_at DESC, v.id`,
    )
    .all({ group: groupId, mark })
    .map((row) => ({ mark: parseMark(groupId, row), vacancy: parseFoundVacancy(String(row.found_vacancy_id), row.record) }));
}

/** The ids of the vacancies in the found list that have a posting with one of these addresses, each with its address. */
export function findByAddress(store: Store, groupId: string, urls: string[]): Map<string, string> {
  const rows = store.db
    .prepare(
      `SELECT g.found_vacancy_id AS id, p.value ->> 'url' AS url
       FROM group_found g JOIN found_vacancy v ON v.id = g.found_vacancy_id, json_each(v.record, '$.postings') p
       WHERE g.group_id = ? AND p.value ->> 'url' IN (SELECT value FROM json_each(?))`,
    )
    .all(groupId, JSON.stringify(urls));
  return new Map(rows.map(({ id, url }) => [String(id), String(url)]));
}

/** `created_at` of the group that the data under this id belongs to; null when that is not known. */
export function getGroupInstance(store: Store, groupId: string): string | null {
  const row = store.db.prepare("SELECT created_at FROM group_instance WHERE group_id = ?").get(groupId);
  return row ? String(row.created_at) : null;
}

/** Gives the id to the group made at this time. What an earlier group left under it is removed like in `removeGroup`. */
export function setGroupInstance(store: Store, groupId: string, createdAt: string): void {
  checkGroupId(groupId);
  transaction(store.db, "IMMEDIATE", () => {
    const known = getGroupInstance(store, groupId);
    if (known === createdAt) return;
    if (known !== null) removeGroup(store, groupId);
    store.db.prepare("INSERT INTO group_instance (group_id, created_at) VALUES (?, ?)").run(groupId, createdAt);
  });
}

/**
 * Removes the sources, the proposal, marks and assessments of a group, and its found vacancies that no other group has. Its runs stay without a
 * group: they are the record of what was spent.
 */
export function removeGroup(store: Store, groupId: string): void {
  const { db } = store;
  transaction(db, "IMMEDIATE", () => {
    db.prepare("DELETE FROM assessment WHERE group_id = ?").run(groupId);
    db.prepare("DELETE FROM filter_proposal WHERE group_id = ?").run(groupId);
    // Before the marks, which say what was in the group. The postings and marks of a removed vacancy go with it.
    db.prepare(
      `DELETE FROM found_vacancy
       WHERE id IN (SELECT found_vacancy_id FROM group_found WHERE group_id = :group)
         AND id NOT IN (SELECT found_vacancy_id FROM group_found WHERE group_id <> :group)`,
    ).run({ group: groupId });
    db.prepare("DELETE FROM group_found WHERE group_id = ?").run(groupId);
    db.prepare("DELETE FROM group_source WHERE group_id = ?").run(groupId);
    db.prepare("UPDATE run SET group_id = NULL WHERE group_id = ?").run(groupId);
    db.prepare("DELETE FROM group_instance WHERE group_id = ?").run(groupId);
  });
}
