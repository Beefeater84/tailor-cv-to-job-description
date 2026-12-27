// What a model said about the found vacancies of a group. Whether an assessment is still current is not stored: its
// hashes are compared with the vacancy and the candidate of now.
import { validateAssessment } from "../contract/index.ts";
import type { Assessment } from "../contract/index.ts";
import { StorageError } from "./error.ts";
import { isInGroup } from "./groups.ts";
import { checkGroupId } from "./ids.ts";
import { readRecord } from "./store.ts";
import type { Store } from "./store.ts";
import { transaction } from "./transaction.ts";

const parse = (id: string, record: unknown): Assessment => readRecord(`Stored assessment of "${id}"`, record, validateAssessment);

/** Stores assessments of found vacancies of the group, all or none. One that is there already is replaced. */
export function saveAssessments(store: Store, groupId: string, values: unknown[]): void {
  checkGroupId(groupId);
  const assessments = values.map((value) => validateAssessment(value));
  transaction(store.db, "IMMEDIATE", () => {
    const save = store.db.prepare(
      `INSERT INTO assessment (group_id, found_vacancy_id, record) VALUES (?, ?, ?)
       ON CONFLICT (group_id, found_vacancy_id) DO UPDATE SET record = excluded.record`,
    );
    for (const assessment of assessments) {
      const { found_vacancy_id: id } = assessment;
      if (!isInGroup(store, groupId, id)) throw new StorageError("not_found", `The group "${groupId}" has no found vacancy "${id}"`);
      save.run(groupId, id, JSON.stringify(assessment));
    }
  });
}

/** The assessment of a found vacancy in the group, or null when it has none. */
export function getAssessment(store: Store, groupId: string, foundVacancyId: string): Assessment | null {
  const row = store.db.prepare("SELECT record FROM assessment WHERE group_id = ? AND found_vacancy_id = ?").get(groupId, foundVacancyId);
  return row ? parse(foundVacancyId, row.record) : null;
}

/** All assessments of the group, by the id of the vacancy. */
export function listAssessments(store: Store, groupId: string): Assessment[] {
  return store.db
    .prepare("SELECT found_vacancy_id, record FROM assessment WHERE group_id = ? ORDER BY found_vacancy_id")
    .all(groupId)
    .map(({ found_vacancy_id, record }) => parse(String(found_vacancy_id), record));
}

/**
 * A text that changes when an assessment of the group or one of its found vacancies has changed, also through another
 * group that has the vacancy too. It reads no record in full, so it can be asked often.
 */
export function rankingState(store: Store, groupId: string): string {
  const { db } = store;
  const assessed = db.prepare("SELECT found_vacancy_id || ' ' || (record ->> 'assessed_at') AS state FROM assessment WHERE group_id = ? ORDER BY found_vacancy_id").all(groupId);
  const seen = db
    .prepare("SELECT v.id || ' ' || (v.record ->> 'last_seen_at') || ' ' || length(v.record) AS state FROM group_found g JOIN found_vacancy v ON v.id = g.found_vacancy_id WHERE g.group_id = ? ORDER BY v.id")
    .all(groupId);
  return JSON.stringify([assessed.map(({ state }) => state), seen.map(({ state }) => state)]);
}
