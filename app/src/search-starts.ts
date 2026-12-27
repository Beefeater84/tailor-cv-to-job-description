// The searches this server has started: whether each still works, and what it said at its end. A search that did not come
// to a run in the database is known only here.
import { randomUUID } from "node:crypto";
import type { Group, Refusal, SourceResult } from "../../vacancy-search/src/run/index.ts";
import { HttpError } from "./http.ts";
import type { Ended, SearchProgram } from "./search-program.ts";

export interface StartResult {
  source: string;
  outcome: SourceResult["outcome"];
  refusal: Refusal | null;
  reason: string | null;
  run_id: string | null;
}

export interface SearchStart {
  id: string;
  action: "search" | "continue";
  sources: string[];
  started_at: string;
  state: "working" | "ended";
  /** One for each source; null while it works, and when the search broke off. */
  results: StartResult[] | null;
  /** Why it broke off. */
  message: string | null;
}

const MAX_MESSAGE = 2000;

function readResults(out: string): StartResult[] | null {
  try {
    const value = JSON.parse(out) as SourceResult | SourceResult[];
    return [value].flat().map(({ source, outcome, refusal, reason, run }) => ({ source, outcome, refusal, reason, run_id: run?.run.id ?? null }));
  } catch {
    return null;
  }
}

const failure = ({ code, err }: Ended): string => err.trim().slice(0, MAX_MESSAGE) || `The search ended without a message (exit code ${code ?? "none"})`;

export type GroupKey = Pick<Group, "id" | "createdAt">;

export class SearchStarts {
  readonly #program: SearchProgram;
  /** Those of one group for each id; `createdAt` tells it from an earlier group with the id. */
  readonly #byGroup = new Map<string, { createdAt: string; starts: SearchStart[] }>();

  constructor(program: SearchProgram) {
    this.#program = program;
  }

  /** The searches that work, and those that have ended since the last start; the newest first. */
  list({ id, createdAt }: GroupKey): SearchStart[] {
    const known = this.#byGroup.get(id);
    return known?.createdAt === createdAt ? known.starts : [];
  }

  isWorking(groupId: string): boolean {
    return (this.#byGroup.get(groupId)?.starts ?? []).some(({ state }) => state === "working");
  }

  forget(groupId: string): void {
    this.#byGroup.delete(groupId);
  }

  /** Starts a process and does not wait for it. Refused while another one of this server asks one of the sources: a double click must not pay twice. */
  start(group: GroupKey, action: SearchStart["action"], sources: string[], args: string[]): SearchStart {
    const working = this.list(group).filter(({ state }) => state === "working");
    const busy = sources.find((source) => working.some((other) => other.sources.includes(source)));
    if (busy) throw new HttpError(409, `Nothing was started: a search of ${busy} for this group was still going on`);
    const start: SearchStart = { id: randomUUID(), action, sources, started_at: new Date().toISOString(), state: "working", results: null, message: null };
    this.#byGroup.set(group.id, { createdAt: group.createdAt, starts: [start, ...working] });
    void this.#follow(start, args);
    return start;
  }

  async #follow(start: SearchStart, args: string[]): Promise<void> {
    try {
      const ended = await this.#program.start(args);
      start.results = readResults(ended.out);
      if (!start.results) start.message = failure(ended);
    } catch (error) {
      start.message = `The search could not be started: ${(error as Error).message}`;
    }
    start.state = "ended";
  }
}
