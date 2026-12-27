// Carries out one run that this process has taken: asks the source, stores each page with the state of the run, and
// writes how it ended.
import { setImmediate } from "node:timers/promises";
import { openIntake } from "../collect/index.ts";
import type { SkippedPosting, SourceUpdate, VacancySource } from "../collect/index.ts";
import type { SearchRun } from "../contract/index.ts";
import { StorageError, getRunWork, releaseRun, saveRunWork, storeTogether } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { requireGroup } from "./group.ts";
import { viewOf } from "./view.ts";
import type { RunView } from "./view.ts";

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

/** One warning for all postings that could not be stored: a source with a new format would give hundreds. */
function skippedWarning(skipped: SkippedPosting[]): string[] {
  const [first] = skipped;
  return first ? [`${skipped.length} postings could not be stored, for example "${first.source_id}": ${first.reason}`] : [];
}

/** Runs to the end and gives the last state. Throws only when that state cannot be stored. */
export async function executeRun({ store, root, source, runId, worker, signal, now, onChange }: Execution): Promise<RunView> {
  const view = (): RunView => viewOf(getRunWork(store, runId)!, now());
  const { run: started, group_id, since } = getRunWork(store, runId)!;
  const skipped: SkippedPosting[] = [];
  let run = started;

  const save = (change: Partial<SearchRun>, warnings: string[] = []): void => {
    run = saveRunWork(store, worker, { ...run, ...change }, { now: now(), warnings });
    onChange(view());
  };
  const finish = (change: Partial<SearchRun>, warnings: string[] = []): RunView => {
    // The clock may have been set back.
    const finished_at = new Date(Math.max(now().getTime(), Date.parse(run.started_at!))).toISOString();
    save({ ...change, finished_at }, [...skippedWarning(skipped), ...warnings]);
    releaseRun(store, runId, worker);
    return view();
  };

  try {
    const groupId = group_id!;
    const { filters, filter_use, max_cost_usd, source_run_id } = run;
    const intake = openIntake(store, { source: source.name, groupId, runId, filters, filterUse: filter_use, startedAt: run.started_at! });
    const report = ({ warning, ...change }: SourceUpdate): void => save(change, warning ? [warning] : []);
    // The last look before money is spent.
    requireGroup(root, groupId);
    for await (const page of source.collect({ filters, since, plan: { filter_use, max_cost_usd }, source_run_id, report, signal })) {
      // The page and its counts are one step, and only while the run is ours.
      run = storeTogether(store, () => {
        requireGroup(root, groupId);
        if (getRunWork(store, runId)?.group_id !== groupId) throw new Error(`The search data of the group "${groupId}" was removed during the run`);
        const result = intake.add(page, { now: now() });
        skipped.push(...result.skipped);
        return saveRunWork(store, worker, { ...run, counts: result.counts }, { now: now() });
      });
      onChange(view());
      // Other sources, Ctrl+C and the sign of life get their turn: pages can come without any wait between them.
      await setImmediate();
    }
    const isCostKnown = run.cost_usd !== null;
    return finish(
      { state: "succeeded", counts: run.counts ?? { received: 0, new: 0, known: 0, dropped: 0 }, cost_usd: run.cost_usd ?? run.max_cost_usd },
      isCostKnown ? [] : ["The source did not say what the run cost. The maximum is recorded."],
    );
  } catch (error) {
    if (error instanceof StorageError && error.code === "run_taken") return view();
    const isPaid = run.max_cost_usd > 0;
    if (signal.aborted && (!isPaid || run.source_run_id !== null)) {
      if (skipped.length > 0) save({}, skippedWarning(skipped));
      releaseRun(store, runId, worker);
      return view();
    }
    if (signal.aborted && error === signal.reason) return finish({ state: "failed", cost_usd: 0, error: "Stopped before the source started. Nothing was paid." });
    return finish({ state: "failed", error: (error instanceof Error ? error.message : String(error)).trim() || "Unknown error" });
  }
}
