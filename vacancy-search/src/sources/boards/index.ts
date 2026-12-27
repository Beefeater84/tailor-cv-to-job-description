// The public job boards of companies as job sources, free of charge. Each system is a source of its own: the ids of its
// postings are unique only within it, and a system that fails does not stop the others.
import { companyKey } from "../../contract/index.ts";
import type { FilterName, SearchFilters } from "../../contract/index.ts";
import type { CollectedPosting, SearchRequest, SourcePage, SourcePlan, VacancySource } from "../../collect/index.ts";
import { RequestError, requestJson, withRetries } from "../http.ts";
import type { Fetch } from "../http.ts";
import { objectOf } from "../json.ts";
import { SYSTEMS, boardKey, readBoards } from "./list.ts";
import type { Board, System } from "./list.ts";
import { BOARD_SYSTEMS } from "./systems.ts";

const PAGE_SIZE = 100;
const BOARDS_AT_ONCE = 4;
const ATTEMPTS = 2;
const USER_AGENT = "vacancy-search/0.1";

export interface BoardOptions {
  /** The folder where `search-boards.json` may be. */
  dataRoot: string;
  /** Only for tests: answers in place of the systems. */
  fetch?: Fetch;
  timeoutMs?: number;
  maxBytes?: number;
  pauseMs?: number;
}

interface BoardAnswer {
  postings: CollectedPosting[];
  skipped: number;
  /** Why the board gave nothing. */
  problem: string | null;
}

/** Every filter is applied by code. Those that need data the system does not give are not applied. */
function planOf(system: System, filters: SearchFilters): SourcePlan {
  const known = new Set<FilterName>(["titles_include", "titles_exclude", "countries", "posted_within_days", "companies_exclude", "limit", ...BOARD_SYSTEMS[system].knows]);
  const set = (Object.keys(filters) as (keyof SearchFilters)[]).filter((name) => name !== "schema_version" && filters[name] !== null) as FilterName[];
  const without = set.filter((name) => !known.has(name));
  return {
    filter_use: { by_source: null, by_code: set.filter((name) => known.has(name)), not_applied: without.length > 0 ? without : null },
    max_cost_usd: 0,
    max_results: null,
  };
}

async function askBoard({ system, board, company }: Board, options: BoardOptions, signal: AbortSignal): Promise<BoardAnswer> {
  const { url, jobsIn, postingOf } = BOARD_SYSTEMS[system];
  const { fetch, timeoutMs = 60_000, maxBytes = 64_000_000, pauseMs = 2000 } = options;
  try {
    const answer = await withRetries(
      () => requestJson(url(board), { headers: { "user-agent": USER_AGENT }, timeoutMs, maxBytes, signal, ...(fetch && { fetch }) }),
      { attempts: ATTEMPTS, pauseMs, signal },
    );
    const jobs = jobsIn(answer);
    if (!jobs) return { postings: [], skipped: 0, problem: "the answer has no list of jobs" };
    const postings = jobs.flatMap((job) => postingOf(objectOf(job), company) ?? []);
    return { postings, skipped: jobs.length - postings.length, problem: null };
  } catch (error) {
    // Every error is given back, not thrown: nobody waits for this board yet.
    const problem = error instanceof RequestError && error.status === 404 ? "there is no such board (HTTP 404)" : (error as Error).message;
    return { postings: [], skipped: 0, problem };
  }
}

export function createBoardSource(system: System, options: BoardOptions): VacancySource {
  return {
    name: system,
    isPaid: false,

    plan({ filters }: SearchRequest) {
      return new Promise((resolve) => {
        // A mistake in the file is found before the run starts.
        readBoards(system, options.dataRoot);
        resolve(planOf(system, filters));
      });
    },

    async *collect({ filters, report, signal }): AsyncGenerator<SourcePage> {
      signal.throwIfAborted();
      await report({ cost_usd: 0 });
      const { boards, unknownOff } = readBoards(system, options.dataRoot);
      for (const key of unknownOff) await report({ warning: `The board ${key} is switched off, but it is in no list` });
      const excluded = new Set(filters.companies_exclude?.map(companyKey));
      const wanted = boards.filter(({ company }) => !excluded.has(companyKey(company)));

      const stop = new AbortController();
      const askSignal = AbortSignal.any([signal, stop.signal]);
      const asked: { board: Board; answer: Promise<BoardAnswer> }[] = [];
      let next = 0;
      let failed = 0;
      try {
        // The answers are given in the order of the list, so that the same postings come first in every run.
        while (asked.length > 0 || next < wanted.length) {
          for (; asked.length < BOARDS_AT_ONCE && next < wanted.length; next++) {
            const board = wanted[next]!;
            asked.push({ board, answer: askBoard(board, options, askSignal) });
          }
          const { board, answer } = asked.shift()!;
          const { postings, skipped, problem } = await answer;
          signal.throwIfAborted();
          if (problem !== null) {
            failed++;
            await report({ warning: `The board ${boardKey(board)} (${board.company}) was not read: ${problem}` });
          }
          for (let start = 0; start < postings.length || (start === 0 && skipped > 0); start += PAGE_SIZE) {
            signal.throwIfAborted();
            yield { postings: postings.slice(start, start + PAGE_SIZE), siblings: postings, skipped: start === 0 ? skipped : 0 };
          }
        }
      } finally {
        stop.abort();
      }
      if (failed > 0 && failed === wanted.length) throw new Error(`None of the ${failed} boards of ${system} could be read`);
    },
  };
}

/** One source for each system. */
export function createBoardSources(options: BoardOptions): VacancySource[] {
  return SYSTEMS.map((system) => createBoardSource(system, options));
}
