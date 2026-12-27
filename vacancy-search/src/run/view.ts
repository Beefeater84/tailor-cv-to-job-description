// A run as others see it: the stored record, and whether somebody still works on it.
import type { RunState, SearchRun } from "../contract/index.ts";
import { hasWorker } from "../storage/index.ts";
import type { RunWork } from "../storage/index.ts";

export interface RunView {
  /**
   * The state of the record. `interrupted` is not stored: the record says queued or running, and the process that
   * worked on the run was stopped or has died.
   */
  status: RunState | "interrupted";
  /** Whether `continueSearch` can bring the run to its end without paying again. */
  can_continue: boolean;
  /** A paid run that broke off at its start: nobody knows whether it runs at the source and costs money. */
  is_start_uncertain: boolean;
  group_id: string | null;
  /** The time from which the source was asked for postings; null for all. */
  since: string | null;
  /** What went wrong without stopping the run. */
  warnings: string[];
  run: SearchRun;
}

export function viewOf(work: RunWork, now: Date): RunView {
  const { run, group_id, since, warnings } = work;
  const isOpen = run.state === "queued" || run.state === "running";
  const status = isOpen && !hasWorker(work, now) ? "interrupted" : run.state;
  const isPaid = run.max_cost_usd > 0;
  const isOver = status === "interrupted" || status === "failed";
  // A run that certainly did not start has the cost 0.
  const is_start_uncertain = isOver && isPaid && run.source_run_id === null && run.cost_usd === null;
  // A paid source tells the cost after all results are read. Without it, a run that failed has results that are paid
  // for and not read. So has one with results that this program could not read: a newer one may.
  const isUnread = run.cost_usd === null || (run.counts !== null && run.counts.received > 0 && run.counts.skipped === run.counts.received);
  const can_continue =
    group_id !== null && (isPaid ? run.source_run_id !== null && (status === "interrupted" || (status === "failed" && isUnread)) : status === "interrupted");
  return { status, can_continue, is_start_uncertain, group_id, since, warnings, run };
}
