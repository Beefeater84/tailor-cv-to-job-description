// The work on a run: which process carries it out, and what is known besides the record of the contract. A process that
// works says so again and again. One that has been silent for too long is dead, and another one may take its run.
import { StorageError } from "./error.ts";
import { parseRun } from "./runs.ts";
import { sortableTime } from "./store.ts";
import type { Store } from "./store.ts";
import { explainBusy, transaction } from "./transaction.ts";
import { validateRun } from "../contract/index.ts";
import type { SearchRun } from "../contract/index.ts";

/** Longer than any work a process does without a pause, including the wait for a busy database. */
export const WORKER_SILENT_MS = 30_000;

export interface RunWork {
  run: SearchRun;
  /** Null for a run whose group was removed. */
  group_id: string | null;
  /** The time from which the source was asked for postings; null for all. */
  since: string | null;
  /** What went wrong without stopping the run. */
  warnings: string[];
  /** Id of the process that carries out the run; null when nobody does. */
  worker: string | null;
  worker_seen_at: string | null;
}

function parseWork(row: Record<string, unknown>): RunWork {
  const textOrNull = (value: unknown): string | null => (value === null ? null : String(value));
  return {
    run: parseRun(row),
    group_id: textOrNull(row.group_id),
    since: textOrNull(row.since),
    warnings: JSON.parse(String(row.warnings)) as string[],
    worker: textOrNull(row.worker),
    worker_seen_at: textOrNull(row.worker_seen_at),
  };
}

/** Whether a living process carries out the run. A time far in the future is of a clock that was wrong, not of a living process. */
export function hasWorker({ worker, worker_seen_at }: RunWork, now: Date): boolean {
  return worker !== null && worker_seen_at !== null && Math.abs(now.getTime() - Date.parse(worker_seen_at)) < WORKER_SILENT_MS;
}

export function getRunWork(store: Store, runId: string): RunWork | null {
  const row = store.db.prepare("SELECT * FROM run WHERE id = ?").get(runId);
  return row ? parseWork(row) : null;
}

/** Like `listRuns`: the newest first, null for the runs without a group. */
export function listRunWork(store: Store, groupId: string | null): RunWork[] {
  return store.db.prepare("SELECT * FROM run WHERE group_id IS ? ORDER BY created_at DESC, id").all(groupId).map(parseWork);
}

/** Makes `worker` the process that carries out a stored run. Its warnings start anew. Refused while another one is alive. */
export function takeRun(store: Store, runId: string, worker: string, { now, since }: { now: Date; since: string | null }): void {
  transaction(store.db, "IMMEDIATE", () => {
    const work = getRunWork(store, runId);
    if (!work) throw new StorageError("not_found", `There is no search run "${runId}"`);
    if (work.worker !== worker && hasWorker(work, now)) throw new StorageError("run_taken", `The run "${runId}" is carried out by another process`);
    store.db
      .prepare("UPDATE run SET worker = ?, worker_seen_at = ?, since = ?, warnings = '[]' WHERE id = ?")
      .run(worker, sortableTime(now.toISOString()), since, runId);
  });
}

/** Says that the process is alive, for all its runs. */
export function keepRuns(store: Store, worker: string, now: Date): void {
  explainBusy(() => store.db.prepare("UPDATE run SET worker_seen_at = ? WHERE worker = ?").run(sortableTime(now.toISOString()), worker));
}

/**
 * Stores the next state of a run and adds warnings to it. Throws `run_taken` when `worker` does not carry it out any
 * more: after a long sleep of the computer, for example, another process may have continued it.
 */
export function saveRunWork(store: Store, worker: string, value: SearchRun, { now, warnings = [] }: { now: Date; warnings?: string[] }): SearchRun {
  const run = validateRun(value);
  return transaction(store.db, "IMMEDIATE", () => {
    const work = getRunWork(store, run.id);
    if (work?.worker !== worker) throw new StorageError("run_taken", `The run "${run.id}" is not carried out by this process any more`);
    store.db
      .prepare("UPDATE run SET record = ?, warnings = ?, worker_seen_at = ? WHERE id = ?")
      .run(JSON.stringify(run), JSON.stringify([...work.warnings, ...warnings]), sortableTime(now.toISOString()), run.id);
    return run;
  });
}

/** The process does not work on the run any more. Nothing happens when it is another one's. */
export function releaseRun(store: Store, runId: string, worker: string): void {
  explainBusy(() => store.db.prepare("UPDATE run SET worker = NULL, worker_seen_at = NULL WHERE id = ? AND worker = ?").run(runId, worker));
}
