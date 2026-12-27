// Carries out one run that this process has taken: asks the source, stores each page with the state of the run, and
// writes how it ended.
import { setTimeout as sleep } from "node:timers/promises";
import { NotStartedError, openIntake } from "../collect/index.ts";
import type { Intake, SkippedPosting, SourceUpdate, VacancySource } from "../collect/index.ts";
import type { SearchRun } from "../contract/index.ts";
import { StorageError, getRunWork, releaseRun, saveRunWork } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { openGroup } from "./group.ts";
import { viewOf } from "./view.ts";
import type { RunView } from "./view.ts";

/** Another process may hold the database for longer than one wait for it. What a paid run found must not be lost then. */
const PATIENCE_MS = 5 * 60_000;

export interface Execution {
  store: Store;
  root: string;
  source: VacancySource;
  runId: string;
  worker: string;
  signal: AbortSignal;
  now(): Date;
  /** Called after each change of the stored run. */
  onChange(view: RunView): void;
}

/** Writes to the database, again and again while other processes hold it. `write` must change nothing when it fails. */
async function whenFree<T>(write: () => T): Promise<T> {
  const deadline = Date.now() + PATIENCE_MS;
  for (;;) {
    try {
      return write();
    } catch (error) {
      if (!(error instanceof StorageError) || error.code !== "locked" || Date.now() > deadline) throw error;
      await sleep(50);
    }
  }
}

/** One warning for all records that were lost: a source with a new format would give hundreds. */
function skippedWarning({ counts }: SearchRun, skipped: SkippedPosting[]): string[] {
  if (!counts?.skipped) return [];
  const [first] = skipped;
  return [`${counts.skipped} of ${counts.received} records could not be used${first ? `, for example "${first.source_id}": ${first.reason}` : ""}`];
}

function crowdingHint(intake: Intake): string[] {
  const company = intake.crowdingCompany();
  if (!company) return [];
  const { name, postings, of } = company;
  return [`${postings} of the ${of} postings are of one company under different titles: ${name}. To leave it out next time, add its name to companies_exclude in the filters`];
}

/** Runs to the end and gives the last state. Throws only when that state cannot be stored. */
export async function executeRun({ store, root, source, runId, worker, signal, now, onChange }: Execution): Promise<RunView> {
  const view = (): RunView => viewOf(getRunWork(store, runId)!, now());
  const { run: started, group_id, since } = getRunWork(store, runId)!;
  const { filters, filter_use, max_cost_usd, max_results, source_run_id } = started;
  const groupId = group_id!;
  const isPaid = max_cost_usd > 0;
  const skipped: SkippedPosting[] = [];
  let run = started;
  let isAsked = false;

  /** The group may have been deleted, and made again with the same id. */
  const checkGroup = (): void => {
    openGroup(store, root, groupId);
    if (getRunWork(store, runId)?.group_id !== groupId) throw new Error(`The search data of the group "${groupId}" was removed during the run`);
  };
  const save = async (change: Partial<SearchRun>, warnings: string[] = []): Promise<void> => {
    run = await whenFree(() => saveRunWork(store, worker, { ...run, ...change }, { now: now(), warnings }));
    onChange(view());
  };
  const release = async (): Promise<RunView> => {
    await whenFree(() => releaseRun(store, runId, worker));
    return view();
  };
  const finish = async (change: Partial<SearchRun>, warnings: string[] = []): Promise<RunView> => {
    // The clock may have been set back.
    const finished_at = new Date(Math.max(now().getTime(), Date.parse(run.started_at!))).toISOString();
    await save({ ...change, finished_at }, [...skippedWarning(run, skipped), ...warnings]);
    return release();
  };

  try {
    // The last look before money is spent.
    checkGroup();
    const intake = openIntake(store, { source: source.name, groupId, runId, filters, filterUse: filter_use, startedAt: run.started_at! });
    const report = ({ warning, ...change }: SourceUpdate): Promise<void> => save(change, warning ? [warning] : []);
    isAsked = true;
    for await (const page of source.collect({ filters, since, plan: { filter_use, max_cost_usd, max_results }, source_run_id, report, signal })) {
      const prepared = intake.prepare(page, { now: now() });
      // The page and its counts are one step, and only while the run is ours.
      await whenFree(() => {
        let saved = run;
        const result = intake.store(prepared, (counts) => {
          checkGroup();
          saved = saveRunWork(store, worker, { ...run, counts }, { now: now() });
        });
        run = saved;
        skipped.push(...result.skipped);
      });
      onChange(view());
      // Other processes, other sources, Ctrl+C and the sign of life get their turn: pages can come without any wait.
      await sleep(1);
    }
    const counts = run.counts ?? { received: 0, new: 0, known: 0, added: 0, dropped: 0, over_limit: 0, skipped: 0 };
    if (counts.received > 0 && counts.skipped === counts.received) {
      return await finish({ state: "failed", error: `None of the ${counts.received} records could be used. The source may have changed its format; an update of this program may be needed.` });
    }
    const warnings = isPaid ? crowdingHint(intake) : [];
    if (run.cost_usd === null) warnings.push("The source did not say what the run cost. The maximum is recorded.");
    return await finish({ state: "succeeded", counts, cost_usd: run.cost_usd ?? max_cost_usd }, warnings);
  } catch (error) {
    if (error instanceof StorageError && error.code === "run_taken") return view();
    if (signal.aborted && (!isPaid || run.source_run_id !== null)) {
      if (run.counts?.skipped) await save({}, skippedWarning(run, skipped));
      return release();
    }
    const message = (error instanceof Error ? error.message : String(error)).trim() || "Unknown error";
    if (isPaid && run.source_run_id === null) {
      if (!isAsked || error instanceof NotStartedError) return finish({ state: "failed", cost_usd: 0, error: message });
      if (signal.aborted && error === signal.reason) return finish({ state: "failed", cost_usd: 0, error: "Stopped before the source started. Nothing was paid." });
    }
    // Without a cost, the view shows that something may be paid for.
    return finish({ state: "failed", error: message });
  }
}
