// Search runs. A run holds its own copy of the filters it used.
import { validateRun } from "../contract/index.ts";
import type { SearchRun } from "../contract/index.ts";
import { StorageError } from "./error.ts";
import { checkGroupId } from "./ids.ts";
import { readRecord, sortableTime } from "./store.ts";
import type { Store } from "./store.ts";
import { explainBusy } from "./transaction.ts";

export function parseRun(row: Record<string, unknown>): SearchRun {
  return readRecord(`Stored search run "${String(row.id)}"`, row.record, validateRun);
}

/** Stores a new run. `groupId` is the group it searches for, null for a run without one. */
export function addRun(store: Store, value: unknown, groupId: string | null): SearchRun {
  const run = validateRun(value);
  if (groupId !== null) checkGroupId(groupId);
  const { changes } = explainBusy(() =>
    store.db
      .prepare("INSERT INTO run (id, group_id, created_at, record) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .run(run.id, groupId, sortableTime(run.created_at), JSON.stringify(run)),
  );
  if (changes === 0) throw new StorageError("exists", `There is already a search run "${run.id}"`);
  return run;
}

/** Replaces a stored run with its next state. The run stays in its group. */
export function updateRun(store: Store, value: unknown): SearchRun {
  const run = validateRun(value);
  const { changes } = explainBusy(() =>
    store.db.prepare("UPDATE run SET created_at = ?, record = ? WHERE id = ?").run(sortableTime(run.created_at), JSON.stringify(run), run.id),
  );
  if (changes === 0) throw new StorageError("not_found", `There is no search run "${run.id}"`);
  return run;
}

/** The run with this id, or null. */
export function getRun(store: Store, id: string): SearchRun | null {
  const row = store.db.prepare("SELECT id, record FROM run WHERE id = ?").get(id);
  return row ? parseRun(row) : null;
}

/** The runs of a group, the newest first; null gives the runs without a group, also those of removed groups. */
export function listRuns(store: Store, groupId: string | null): SearchRun[] {
  return store.db.prepare("SELECT id, record FROM run WHERE group_id IS ? ORDER BY created_at DESC, id").all(groupId).map(parseRun);
}
