// The vacancy search of a group: filters, cost, starting and following searches, and the found list. A search runs in
// `search-program.ts`; what it finds and how it goes on is read from its database.
import { createHash } from "node:crypto";
import { readGroup } from "../../tailor-cv/src/storage/index.ts";
import { COUNTRY_CODES } from "../../vacancy-search/src/collect/index.ts";
import { ContractError } from "../../vacancy-search/src/contract/index.ts";
import type { FilterName, GroupSource, RunCounts, SearchFilters } from "../../vacancy-search/src/contract/index.ts";
import { getFilterSource, getFilters, listMarks, openGroup, priceBasis, saveFilters, sourceObstacle, usd, viewOf } from "../../vacancy-search/src/run/index.ts";
import type { Group, PlannedSource, RunView, SourceObstacle } from "../../vacancy-search/src/run/index.ts";
import { listSources } from "../../vacancy-search/src/sources/index.ts";
import { listRunWork, rankingState } from "../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../vacancy-search/src/storage/index.ts";
import { foundDetails, foundEntries, markFound, takeFound } from "./found.ts";
import type { Mark } from "./found.ts";
import { groupChange, ids } from "./groups.ts";
import { HttpError, asset, sendJson } from "./http.ts";
import { candidateState, openReadings } from "./rank/index.ts";
import type { ReadingState, Readings } from "./readings.ts";
import type { Rankings } from "./rankings.ts";
import type { Call, Route } from "./router.ts";
import type { SearchProgram } from "./search-program.ts";
import type { SearchStart, SearchStarts } from "./search-starts.ts";
import { examplesVersion, readExamples, similarView } from "./similar/index.ts";
import type { SimilarView } from "./similar/index.ts";

export interface SearchOptions {
  root: string;
  /** The open database. */
  store: () => Store;
  program: SearchProgram;
  starts: SearchStarts;
  rankings: Rankings;
  readings: Readings;
  /** The windows that propose filters. */
  proposals: Readings;
}

export interface RunEntry extends Pick<RunView, "status" | "can_continue" | "is_start_uncertain" | "since" | "warnings"> {
  id: string;
  source: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** Null until the first answer of the source. */
  counts: RunCounts | null;
  /** The most it could cost, and what it did cost; null when that is not known. */
  max_cost_usd: number;
  cost_usd: number | null;
  error: string | null;
  /** Filters the source has no data for. */
  not_applied: FilterName[] | null;
}

export interface SearchView {
  /** Null when none are saved. */
  filters: SearchFilters | null;
  /** `examples`: they came from a proposal. Null without filters. */
  filters_from: GroupSource["kind"] | null;
  /** `basis` says what a price shown now would be for; one with another basis is out of date. Null without filters. */
  sources: { name: string; is_paid: boolean; obstacle: SourceObstacle | null; basis: string | null }[];
  /** The newest first. */
  runs: RunEntry[];
  starts: SearchStart[];
  /**
   * `version` changes when the found list may have changed, so that the page asks for it only then. `ranking_version` does
   * the same for its ranking, which also depends on the profile and on what the model has read.
   */
  found: Record<Mark, number> & { version: string; ranking_version: string };
  reading: ReadingState;
  similar: SimilarView;
}

export interface CostEntry {
  source: string;
  is_paid: boolean;
  /** Whole cents, rounded up: the sum to show, and to send back as accepted. Null when the source cannot be used now. */
  max_cost_usd: number | null;
  max_results: number | null;
  /** Only postings since this time are asked for; null for all. */
  since: string | null;
  not_applied: FilterName[] | null;
  /** What the price is for: the filters and the last run of the source. To send back with the accepted sum. */
  basis: string;
  /** Why the source cannot be used now. */
  problem: string | null;
}

const SOURCES = listSources();
const isPaid = (name: string): boolean => SOURCES.some((source) => source.name === name && source.is_paid);

/** A group that can be read, and whose search data is its own; a missing one is 404. */
export function checkGroup({ root, store }: SearchOptions, groupId: string): Group {
  if (!readGroup(root, groupId)) throw new HttpError(404, `Group not found: ${groupId}`);
  return openGroup(store(), root, groupId);
}

export function runViews(store: Store, groupId: string): RunView[] {
  const now = new Date();
  return listRunWork(store, groupId).map((work) => viewOf(work, now));
}

function runEntry({ run, status, can_continue, is_start_uncertain, since, warnings }: RunView): RunEntry {
  const { id, source, created_at, started_at, finished_at, counts, max_cost_usd, cost_usd, error, filter_use } = run;
  return { id, source, status, can_continue, is_start_uncertain, since, warnings, created_at, started_at, finished_at, counts, max_cost_usd, cost_usd, error, not_applied: filter_use.not_applied };
}

const digest = (value: unknown): string => createHash("sha1").update(JSON.stringify(value)).digest("hex");

/**
 * Taking a vacancy changes what the others are compared with; hiding one changes the counts of the market map. What is
 * being read now is not offered to be read.
 */
function rankingVersion({ root, store }: SearchOptions, { id, createdAt }: Group, { examples } = readExamples(store(), root, id), marks = listMarks(store(), root, id)): string {
  return digest([createdAt, examplesVersion(examples), marks.map(({ found_vacancy_id, mark }) => [found_vacancy_id, mark === "hidden"]), rankingState(store(), id), candidateState(root), openReadings(root, id).ids]);
}

function searchView(options: SearchOptions, group: Group): SearchView {
  const { root, store: open, starts } = options;
  const store = open();
  const groupId = group.id;
  const views = runViews(store, groupId);
  const marks = listMarks(store, root, groupId);
  const count = (wanted: Mark): number => marks.filter(({ mark }) => mark === wanted).length;
  // Found vacancies change only through their marks and through runs.
  const version = digest([marks, views.map(({ run }) => [run.id, run.state, run.counts])]);
  const source = getFilterSource(store, root, groupId);
  const filters = source?.filters ?? null;
  const examples = readExamples(store, root, groupId);
  const runs = views.map(({ run }) => run);
  return {
    filters,
    filters_from: source?.kind ?? null,
    sources: SOURCES.map(({ name, is_paid }) => ({ name, is_paid, obstacle: sourceObstacle(views, name), basis: filters && priceBasis(filters, runs, name) })),
    runs: views.map(runEntry),
    starts: starts.list(group),
    found: { new: count("new"), hidden: count("hidden"), taken: count("taken"), version, ranking_version: rankingVersion(options, group, examples, marks) },
    reading: options.readings.state(groupId),
    similar: similarView(store, root, groupId, examples.examples, options.proposals.state(groupId)),
  };
}

export function flag(value: unknown, name: string): boolean {
  if (value !== undefined && typeof value !== "boolean") throw new HttpError(400, `"${name}" must be true or false`);
  return value ?? false;
}

/** The sources to ask: without a choice, the free ones. */
function chosenSources(value: unknown): string[] {
  if (value === undefined) return SOURCES.filter(({ is_paid }) => !is_paid).map(({ name }) => name);
  const known = SOURCES.map(({ name }) => name);
  if (!Array.isArray(value) || value.length === 0 || !value.every((name) => known.includes(name))) throw new HttpError(400, `"sources" must be a list of: ${known.join(", ")}`);
  return [...new Set(value as string[])];
}

/** The sum the user has accepted, as it goes on the command line; null when only free sources are asked. */
function acceptedSum(value: unknown, sources: string[]): string | null {
  const paid = sources.filter(isPaid);
  if (value === undefined || value === null) {
    if (paid.length > 0) throw new HttpError(400, `${paid.join(", ")} costs money. Accept its maximum cost first`);
    return null;
  }
  if (typeof value !== "number" || !(value > 0) || !/^\d+(\.\d{1,2})?$/.test(String(value))) throw new HttpError(400, `"max_cost_usd" must be a sum in USD with whole cents`);
  if (paid.length === 0) throw new HttpError(400, "These sources are free, there is no cost to accept");
  return String(value);
}

/** Saves filters that came from the page: here the contract is broken by the request, not by a stored file. */
export function savedFilters(save: () => SearchFilters): { filters: SearchFilters } {
  try {
    return { filters: save() };
  } catch (error) {
    if (error instanceof ContractError) throw new HttpError(400, error.message, { violations: error.violations });
    throw error;
  }
}

function requireFilters(store: Store, root: string, groupId: string): SearchFilters {
  const filters = getFilters(store, root, groupId);
  if (!filters) throw new HttpError(409, "Save the filters first: the search needs at least one title");
  return filters;
}

/** The basis of the accepted price for each paid source. */
function acceptedBasis(value: unknown, sources: string[]): [source: string, basis: string][] {
  const given = (value ?? {}) as Record<string, unknown>;
  return sources.filter(isPaid).map((source) => {
    const basis = given[source];
    if (typeof basis !== "string" || !/^[0-9a-f]{16}$/.test(basis)) throw new HttpError(400, `"basis" must have the basis of the accepted price of ${source}`);
    return [source, basis];
  });
}

async function maximumCost(program: SearchProgram, groupId: string, full: boolean): Promise<CostEntry[]> {
  const { out, err } = await program.ask(["search:cost", groupId, "--json", ...(full ? ["--full"] : [])]);
  let planned: PlannedSource[];
  try {
    planned = JSON.parse(out) as PlannedSource[];
  } catch {
    throw new HttpError(502, err.trim() || "The search program did not say what the search costs");
  }
  return planned.map(({ source, plan, since, basis, problem }) => ({
    source,
    is_paid: isPaid(source),
    max_cost_usd: plan && Number(usd(plan.max_cost_usd)),
    max_results: plan?.max_results ?? null,
    since,
    not_applied: plan?.filter_use.not_applied ?? null,
    basis,
    problem,
  }));
}

function markFrom(value: string | null): Mark | null {
  if (value === null || value === "new" || value === "hidden" || value === "taken") return value;
  throw new HttpError(400, `"mark" must be new, hidden or taken`);
}

export function searchRoutes(options: SearchOptions): Route[] {
  const { root, store, program, starts } = options;
  const names = new Intl.DisplayNames("en", { type: "region" });
  const countries = COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, "en"));

  const read = (path: string, answer: (group: Group, foundId: string, query: URLSearchParams) => unknown): Route => ({
    method: "GET",
    path: `/api/groups/:id/${path}`,
    handle(response, { params: { id = "", found = "" }, query }) {
      sendJson(response, 200, answer(checkGroup(options, id), found, query));
    },
  });
  const change = (action: string, run: (group: Group, body: Call["body"]) => unknown): Route => groupChange(action, (id, body) => run(checkGroup(options, id), body));

  return [
    ...(["search-panel.js", "search-view.js", "name-picker.js", "found-list.js", "found-view.js", "rank-panel.js", "rank-view.js"] as const).map((name) => asset(`/assets/${name}`, name)),
    { method: "GET", path: "/api/countries", handle: (response) => sendJson(response, 200, countries) },
    read("search", (group) => searchView(options, group)),
    read("found", ({ id }, _, query) => foundEntries(store(), root, id, markFrom(query.get("mark")))),
    read("found/:found", ({ id }, found) => foundDetails(store(), root, id, found)),
    {
      method: "GET",
      path: "/api/groups/:id/ranking",
      async handle(response, { params: { id = "" } }) {
        const { rankings } = options;
        const asked = rankings.get(id, rankingVersion(options, checkGroup(options, id)));
        const version = rankings.versionOf(id);
        try {
          sendJson(response, 200, { version, ...(await asked).view });
        } catch (error) {
          throw error instanceof HttpError ? new HttpError(error.code, error.message, { version }) : error;
        }
      },
    },
    change("ranking/retry", ({ id }) => options.rankings.retry(id)),
    change("filters", ({ id }, body) => savedFilters(() => saveFilters(store(), root, id, body))),
    change("search/cost", async ({ id }, body) => {
      requireFilters(store(), root, id);
      return { sources: await maximumCost(program, id, flag(body.full, "full")) };
    }),
    change("search/start", (group, body) => {
      const { id } = group;
      const sources = chosenSources(body.sources);
      const sum = acceptedSum(body.max_cost_usd, sources);
      const flags = [...(flag(body.full, "full") ? ["--full"] : []), ...(flag(body.leave_unfinished, "leave_unfinished") ? ["--leave-unfinished"] : [])];
      const basis = acceptedBasis(body.basis, sources);
      const filters = requireFilters(store(), root, id);
      const runs = runViews(store(), id).map(({ run }) => run);
      if (basis.some(([source, accepted]) => priceBasis(filters, runs, source) !== accepted)) {
        throw new HttpError(409, "The filters were changed, or the source was searched again, after this price was shown. Nothing was started or paid. Check the price again");
      }
      // The search compares the sum with the price at its start, and the basis when it stores its run: it does not start when they do not fit.
      const args = ["search:run", id, "--json", ...sources.flatMap((name) => ["--source", name]), ...(sum === null ? [] : ["--max-cost", sum]), ...basis.flatMap(([source, accepted]) => ["--basis", `${source}:${accepted}`]), ...flags];
      return { start: starts.start(group, "search", sources, args) };
    }),
    change("search/continue", (group, body) => {
      const view = runViews(store(), group.id).find(({ run }) => run.id === body.run_id);
      if (!view) throw new HttpError(404, "This group has no such search run");
      if (!view.can_continue) throw new HttpError(409, "This run cannot be continued: it is going on, or there is nothing left to read");
      return { start: starts.start(group, "continue", [view.run.source], ["search:continue", view.run.id, "--json"]) };
    }),
    change("found/take", ({ id }, body) => takeFound(store(), root, id, ids(body.ids))),
    change("found/hide", ({ id }, body) => markFound(store(), root, id, ids(body.ids), "hidden")),
    change("found/show", ({ id }, body) => markFound(store(), root, id, ids(body.ids), "new")),
  ];
}
