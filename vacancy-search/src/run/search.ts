// Starts searches and continues interrupted ones. A search is one run for each source, side by side.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { SearchRequest, SourcePlan, VacancySource } from "../collect/index.ts";
import { SEARCH_VERSION, validateFilters } from "../contract/index.ts";
import type { GroupSource, SearchFilters, SearchRun } from "../contract/index.ts";
import { WORKER_SILENT_MS, addRun, getGroupSearch, getProposal, getRunWork, keepRuns, listRunWork, listRuns, releaseRun, removeProposal, saveGroupSource, saveRunWork, storeTogether, takeRun } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { executeRun } from "./execute.ts";
import { openGroup } from "./group.ts";
import type { Group } from "./group.ts";
import { usd } from "./money.ts";
import { viewOf } from "./view.ts";
import type { RunView } from "./view.ts";

/** The group source with the filters of the search: set by the candidate, or derived from example vacancies. */
const FILTERS_ID = "filters";

/** Asked for again on a repeat: a posting can reach a source some hours after its publication. */
const OVERLAP_MS = 24 * 60 * 60 * 1000;

/** A run that lost a larger share of its records than this is not one to build on. */
const MAY_BE_LOST = 0.1;

/** Several signs of life fit into the silence after which a process counts as dead. */
const SIGN_OF_LIFE_MS = WORKER_SILENT_MS / 6;

export interface SearchContext {
  store: Store;
  /** The data root, with the groups. */
  root: string;
  sources: VacancySource[];
  /** Stops the search; what it has stored stays, and its runs can be continued. */
  signal?: AbortSignal;
  /** Called after each change of a run. */
  onChange?: (view: RunView) => void;
  /** Only for tests. */
  now?: () => Date;
}

/** The filters of a group with where they come from, or null when none are saved. */
export function getFilterSource(store: Store, root: string, groupId: string): GroupSource | null {
  openGroup(store, root, groupId);
  return getGroupSearch(store, groupId).sources?.find(({ id }) => id === FILTERS_ID) ?? null;
}

/** The filters of a group, or null when none are saved. */
export const getFilters = (store: Store, root: string, groupId: string): SearchFilters | null => getFilterSource(store, root, groupId)?.filters ?? null;

/**
 * Saves the filters of a group in place of the ones it had. A key that is left out is a filter that is not set.
 * `exampleIds`: the vacancies the filters were derived from; null when the candidate set them.
 */
export function saveFilters(store: Store, root: string, groupId: string, value: unknown, exampleIds: string[] | null = null): SearchFilters {
  openGroup(store, root, groupId);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("The filters must be a JSON object");
  const notSet = {
    titles_exclude: null, countries: null, work_formats: null, company_size: null, years_of_experience: null, languages: null,
    posted_within_days: null, companies_exclude: null, exclude_agencies: null,
  };
  const filters = validateFilters({ schema_version: SEARCH_VERSION, ...notSet, ...value });
  saveGroupSource(store, groupId, exampleIds ? { id: FILTERS_ID, kind: "examples", filters, example_vacancy_ids: exampleIds } : { id: FILTERS_ID, kind: "filters", filters, example_vacancy_ids: null });
  return filters;
}

/**
 * Saves filters that came from the proposal of the group, as they are or edited, with its examples. The proposal has then
 * done its work and is removed. `proposedAt`: which proposal the candidate has seen. Throws when there is another one now, or none.
 */
export function saveProposedFilters(store: Store, root: string, groupId: string, value: unknown, proposedAt: string): SearchFilters {
  return storeTogether(store, () => {
    openGroup(store, root, groupId);
    const proposal = getProposal(store, groupId);
    if (proposal?.proposed_at !== proposedAt) throw new Error(`The proposal was ${proposal ? "replaced by a newer one" : "saved or discarded already"}. Nothing was saved`);
    const filters = saveFilters(store, root, groupId, value, proposal.examples.map(({ vacancy_id }) => vacancy_id));
    removeProposal(store, groupId);
    return filters;
  });
}

function requireFilters(store: Store, root: string, groupId: string): SearchFilters {
  const filters = getFilters(store, root, groupId);
  if (!filters) throw new Error(`The group "${groupId}" has no filters. Save them first: npm run search:filters -- ${groupId} <filters.json>`);
  return filters;
}

/**
 * The time from which a paid source has to be asked: its last succeeded run has the older postings. Null, which asks for
 * all, when that run had other filters, may have been cut by its limit or lost many records, and for a free source.
 */
function sinceLastRun(store: Store, groupId: string, source: VacancySource, filters: SearchFilters): string | null {
  if (!source.isPaid) return null;
  const last = listRunWork(store, groupId).find(({ run }) => run.source === source.name && run.state === "succeeded")?.run;
  if (!last || !isDeepStrictEqual(last.filters, filters)) return null;
  const { received, over_limit, skipped } = last.counts!;
  const isCut = over_limit > 0 || (last.max_results !== null && received >= last.max_results);
  if (isCut || skipped > received * MAY_BE_LOST) return null;
  return new Date(Date.parse(last.started_at!) - OVERLAP_MS).toISOString();
}

/**
 * What a price is for: the filters and the last run of the source, as a short text to compare. With another one, the
 * price is out of date: the search would be another one, or somebody has just paid for the same one.
 */
export function priceBasis(filters: SearchFilters, runs: SearchRun[], source: string): string {
  const last = runs.find((run) => run.source === source);
  const parts = [Object.entries(filters).sort(([a], [b]) => (a < b ? -1 : 1)), last ? [last.id, last.state] : null];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

export interface PlannedSource {
  source: string;
  /** What a run would do and cost at most; null when the source cannot be used now. */
  plan: SourcePlan | null;
  since: string | null;
  /** What the price is for, see `priceBasis`. */
  basis: string;
  /** Why the source cannot be used; null when it can. */
  problem: string | null;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function planSource(source: VacancySource, request: SearchRequest, basis: string): Promise<PlannedSource> {
  const { since } = request;
  try {
    return { source: source.name, plan: await source.plan(request), since, basis, problem: null };
  } catch (error) {
    return { source: source.name, plan: null, since, basis, problem: reasonOf(error) };
  }
}

/** What a search would do and cost at most, for each source of the context. Starts nothing. */
export function planSearch({ store, root, sources }: SearchContext, groupId: string, { full = false } = {}): Promise<PlannedSource[]> {
  const filters = requireFilters(store, root, groupId);
  const runs = listRuns(store, groupId);
  return Promise.all(sources.map((source) => planSource(source, { filters, since: full ? null : sinceLastRun(store, groupId, source, filters) }, priceBasis(filters, runs, source.name))));
}

/**
 * Why a source was not asked, for a program that has its own words. `no_consent`: it costs money, and no sum was
 * accepted. `too_expensive`: more than the accepted sum. `going_on`: another run of it is not over. `unread_results`:
 * its last run is paid for and not read. `uncertain_start`: its last run may cost money, nobody knows. `outdated_price`:
 * the filters or the last run of a paid source have changed since the price was calculated. `source_problem`: the source
 * cannot be used now. `stopped`: the user stopped the search before.
 */
export type Refusal = "no_consent" | "too_expensive" | "going_on" | "unread_results" | "uncertain_start" | "outdated_price" | "source_problem" | "stopped";

export interface SourceObstacle {
  refusal: "going_on" | "unread_results" | "uncertain_start";
  reason: string;
  /** The run that is in the way. */
  run_id: string;
}

/** Why a new run of this source must not start now, or null. `runs` are those of the group, the newest first. */
export function sourceObstacle(runs: RunView[], source: string, leaveUnfinished = false): SourceObstacle | null {
  const views = runs.filter(({ run }) => run.source === source);
  const going = views.find(({ status }) => status === "queued" || status === "running");
  if (going) return { refusal: "going_on", run_id: going.run.id, reason: `The run ${going.run.id} of this source is still going on in another process` };
  if (leaveUnfinished) return null;
  // Only the last one: whoever started a later run has decided about the ones before.
  const last = views.find(({ run }) => run.max_cost_usd > 0);
  if (last?.can_continue) {
    const reason = `The run ${last.run.id} is paid for, and its results are not read. Continue it, that costs nothing more: npm run search:continue -- ${last.run.id}. To start a new paid run anyway, add --leave-unfinished`;
    return { refusal: "unread_results", run_id: last.run.id, reason };
  }
  if (last?.is_start_uncertain) {
    const reason = `The run ${last.run.id} broke off while it was being started, so it may have started at the source and cost money. Look at the runs in the account of the source, then add --leave-unfinished to start a new one`;
    return { refusal: "uncertain_start", run_id: last.run.id, reason };
  }
  return null;
}

function obstacle({ store, now = () => new Date() }: SearchContext, groupId: string, source: VacancySource, leaveUnfinished: boolean): SourceObstacle | null {
  const time = now();
  return sourceObstacle(listRunWork(store, groupId).map((work) => viewOf(work, time)), source.name, leaveUnfinished);
}

const OUTDATED = "The filters were changed, or this source was searched again, after the price was calculated. Nothing was started or paid. See the new price with search:cost";

/** A run that was not opened because of an obstacle. */
class ObstacleError extends Error {
  constructor(readonly refusal: Refusal, reason: string) {
    super(reason);
  }
}

/** Stores a new run that this process carries out, and closes the interrupted runs that it replaces. Throws when it must not start. */
function openRun(context: SearchContext, group: Group, source: VacancySource, filters: SearchFilters, planned: { plan: SourcePlan; since: string | null; basis: string }, options: StartOptions, worker: string): string {
  const { store, root, now = () => new Date() } = context;
  const { plan, since, basis } = planned;
  const { id: groupId } = group;
  return storeTogether(store, () => {
    // Again, in one step with the new run: another process may have started one, and the group may be gone.
    if (openGroup(store, root, groupId).createdAt !== group.createdAt) throw new Error(`The group "${groupId}" was deleted and made again before the start`);
    const found = obstacle(context, groupId, source, options.leaveUnfinished ?? false);
    if (found) throw new ObstacleError(found.refusal, found.reason);
    // Also when the other run is over by now: planning takes a while, and the same search must not be paid twice.
    if (source.isPaid && priceBasis(requireFilters(store, root, groupId), listRuns(store, groupId), source.name) !== basis) throw new ObstacleError("outdated_price", OUTDATED);
    const time = now();
    for (const work of listRunWork(store, groupId)) {
      const { status, can_continue, run } = viewOf(work, time);
      if (run.source !== source.name || status !== "interrupted" || (can_continue && run.max_cost_usd > 0)) continue;
      const finished_at = new Date(Math.max(time.getTime(), Date.parse(run.started_at ?? run.created_at))).toISOString();
      takeRun(store, run.id, worker, { now: time, since: work.since });
      saveRunWork(store, worker, { ...run, state: "failed", finished_at, error: "Interrupted. A new run was started in its place." }, { now: time, warnings: work.warnings });
      releaseRun(store, run.id, worker);
    }
    const at = time.toISOString();
    const id = `${source.name}-${at.slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}-${randomBytes(3).toString("hex")}`;
    const run: SearchRun = {
      schema_version: SEARCH_VERSION,
      id,
      source: source.name,
      source_run_id: null,
      filters,
      filter_use: plan.filter_use,
      max_results: plan.max_results,
      state: "running",
      created_at: at,
      started_at: at,
      finished_at: null,
      counts: null,
      max_cost_usd: plan.max_cost_usd,
      cost_usd: null,
      error: null,
    };
    addRun(store, run, groupId);
    takeRun(store, id, worker, { now: time, since });
    return id;
  });
}

/** Says again and again that this process is alive, while `work` goes on. */
async function withWorker<T>({ store, now = () => new Date() }: SearchContext, work: (worker: string) => Promise<T>): Promise<T> {
  const worker = randomUUID();
  const timer = setInterval(() => {
    try {
      keepRuns(store, worker, now());
    } catch {
      // The database is busy: the next sign of life comes soon.
    }
  }, SIGN_OF_LIFE_MS);
  try {
    return await work(worker);
  } finally {
    clearInterval(timer);
  }
}

export interface StartOptions {
  /** Names of the sources the user asked for; null for all. */
  only?: string[] | null;
  /** The most that all paid runs of this search may cost together, in USD. Null, the consent is missing: only free sources are asked. */
  maxCostUsd?: number | null;
  /** Ask a paid source for all postings, also those its last run had. */
  full?: boolean;
  /** Start a paid run although the results of an earlier one are not read. */
  leaveUnfinished?: boolean;
  /** For a paid source by its name, the `basis` of the price that was accepted. It is not started when that has changed. */
  basis?: Record<string, string>;
}

export interface SourceResult {
  source: string;
  /**
   * `skipped`: a paid source without consent that was not asked for by name; it is no failure. `not_started`: nothing
   * was started or paid, and `reason` says why. The others say how the run ended.
   */
  outcome: "succeeded" | "failed" | "interrupted" | "not_started" | "skipped";
  reason: string | null;
  /** Why it was not asked; null when it was, and when the reason is an error nobody planned for. */
  refusal: Refusal | null;
  run: RunView | null;
}

/** A run that has ended, or that this process does not work on any more. */
function resultOf(view: RunView): SourceResult {
  const { status, run } = view;
  if (status === "succeeded" || status === "failed") return { source: run.source, outcome: status, reason: run.error, refusal: null, run: view };
  const reason = status === "interrupted" ? `Stopped. Continue it: npm run search:continue -- ${run.id}` : "Another process has taken over this run";
  return { source: run.source, outcome: "interrupted", reason, refusal: null, run: view };
}

async function carryOut(context: SearchContext, source: VacancySource, runId: string, worker: string): Promise<SourceResult> {
  const { store, root, signal = new AbortController().signal, onChange = () => {}, now = () => new Date() } = context;
  try {
    return resultOf(await executeRun({ store, root, source, runId, worker, signal, now, onChange }));
  } catch (error) {
    // Its end could not be stored. The run is shown as interrupted when this process is gone.
    return { source: source.name, outcome: "failed", reason: reasonOf(error), refusal: null, run: null };
  }
}

/** Asks the sources with the filters of the group. One result for each source; a source that fails does not stop the others. */
export async function startSearch(context: SearchContext, groupId: string, options: StartOptions = {}): Promise<SourceResult[]> {
  const { store, root, signal } = context;
  const { only = null, maxCostUsd = null, full = false, leaveUnfinished = false, basis: accepted = {} } = options;
  const group = openGroup(store, root, groupId);
  const filters = requireFilters(store, root, groupId);
  const runs = listRuns(store, groupId);
  const sources = context.sources.filter(({ name }) => !only || only.includes(name));

  const prepared = await Promise.all(
    sources.map(async (source): Promise<{ source: VacancySource; planned: PlannedSource | null; result: SourceResult | null }> => {
      const stop = (outcome: "not_started" | "skipped", refusal: Refusal, reason: string) => ({ source, planned: null, result: { source: source.name, outcome, reason, refusal, run: null } });
      if (source.isPaid && maxCostUsd === null && !only) return stop("skipped", "no_consent", "Costs money. See the maximum with search:cost, then add --max-cost <usd>");
      const found = obstacle(context, groupId, source, leaveUnfinished);
      if (found) return stop("not_started", found.refusal, found.reason);
      const basis = priceBasis(filters, runs, source.name);
      if (source.isPaid && (accepted[source.name] ?? basis) !== basis) return stop("not_started", "outdated_price", OUTDATED);
      const planned = await planSource(source, { filters, since: full ? null : sinceLastRun(store, groupId, source, filters) }, basis);
      return planned.problem === null ? { source, planned, result: null } : stop("not_started", "source_problem", planned.problem);
    }),
  );

  return withWorker(context, (worker) => {
    let left = maxCostUsd ?? 0;
    const work = prepared.map(({ source, planned, result }): SourceResult | string => {
      if (result) return result;
      const { plan, since, basis } = planned!;
      const cost = plan!.max_cost_usd;
      const refuse = (refusal: Refusal | null, reason: string): SourceResult => ({ source: source.name, outcome: "not_started", reason, refusal, run: null });
      if (signal?.aborted) return refuse("stopped", "Stopped before the start");
      if (cost > 0 && maxCostUsd === null) return refuse("no_consent", `Costs up to ${usd(cost)} USD. To accept that, add --max-cost ${usd(cost)}`);
      if (cost > left) return refuse("too_expensive", `Costs up to ${usd(cost)} USD, more than the ${usd(left)} USD that are accepted. Nothing was started`);
      try {
        const id = openRun(context, group, source, filters, { plan: plan!, since, basis }, options, worker);
        left -= cost;
        context.onChange?.(viewOf(getRunWork(store, id)!, (context.now ?? (() => new Date()))()));
        return id;
      } catch (error) {
        return refuse(error instanceof ObstacleError ? error.refusal : null, reasonOf(error));
      }
    });
    // All runs are stored before the first one starts.
    return Promise.all(work.map((item, i) => (typeof item === "string" ? carryOut(context, prepared[i]!.source, item, worker) : item)));
  });
}

/**
 * Brings an interrupted run to its end. A paid run is not started or paid again: its results are read from the source.
 * Throws when the run cannot be continued.
 */
export function continueSearch(context: SearchContext, runId: string): Promise<SourceResult> {
  const { store, root, sources, now = () => new Date() } = context;
  return withWorker(context, (worker) => {
    const source = storeTogether(store, () => {
      const groupId = getRunWork(store, runId)?.group_id;
      if (groupId) openGroup(store, root, groupId);
      const work = getRunWork(store, runId);
      if (!work) throw new Error(`There is no search run "${runId}"`);
      const { status, can_continue, is_start_uncertain, run } = viewOf(work, now());
      if (status === "queued" || status === "running") throw new Error(`The run ${runId} is still going on in another process`);
      if (status === "succeeded") throw new Error(`The run ${runId} has succeeded, there is nothing to continue`);
      if (work.group_id === null) throw new Error(`The group of the run ${runId} was removed`);
      if (!can_continue) {
        throw new Error(
          status === "failed" && !is_start_uncertain
            ? `The run ${runId} has ended with an error, there is nothing to continue: ${run.error}`
            : `The run ${runId} broke off while it was being started, and its id at the source is not known. Look at the runs in the account of the source`,
        );
      }
      const found = sources.find(({ name }) => name === run.source);
      if (!found) throw new Error(`The source "${run.source}" of the run ${runId} is not known`);
      const time = now();
      takeRun(store, runId, worker, { now: time, since: work.since });
      saveRunWork(store, worker, { ...run, state: "running", started_at: run.started_at ?? time.toISOString(), finished_at: null, error: null }, { now: time });
      return found;
    });
    return carryOut(context, source, runId, worker);
  });
}
