// The rankings the server keeps: one for each group, made again only when its version has changed. Each is made in a
// thread, because it depends on texts from outside: one that takes too long, or needs too much memory, is stopped there.
import { Worker } from "node:worker_threads";
import { HttpError } from "./http.ts";
import type { RankingView } from "./rank/index.ts";
import type { RankingAnswer, RankingTask } from "./rank/worker.ts";

/** A thousand vacancies take less than a second. */
const LIMIT_MS = 10_000;
/** The thread loads its code first, which is slow on a busy computer. */
const START_MS = 60_000;
const MEMORY_MB = 1024;

export interface VersionedRanking {
  /** What it was made for. It can be older than the asked one: ask again then. */
  version: string;
  view: RankingView;
}

interface Kept {
  version: string;
  ranking: Promise<VersionedRanking>;
  state: "going" | "made" | "failed";
}

interface Thread {
  worker: Worker;
  isReady: boolean;
}

export interface RankingOptions {
  limitMs?: number;
  /** Tests give their own threads. */
  start?: () => Worker;
}

const startWorker = (): Worker => new Worker(new URL("./rank/worker.ts", import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB } });

export class Rankings {
  readonly #root: string;
  readonly #limitMs: number;
  readonly #startWorker: () => Worker;
  readonly #kept = new Map<string, Kept>();
  readonly #threads = new Set<Thread>();
  /** At most one thread waits for the next ranking. */
  #idle: Thread | null = null;

  constructor(root: string, { limitMs = LIMIT_MS, start = startWorker }: RankingOptions = {}) {
    this.#root = root;
    this.#limitMs = limitMs;
    this.#startWorker = start;
  }

  /**
   * `version` is of the state before this call. A failure is kept like a result, so that a text that cannot be ranked
   * does not keep the processor busy. A group has one ranking at a time: while it is made, everybody gets that one.
   */
  get(groupId: string, version: string): Promise<VersionedRanking> {
    const known = this.#kept.get(groupId);
    if (known && (known.state === "going" || known.version === version)) return known.ranking;
    const kept: Kept = { version, state: "going", ranking: this.#make(groupId).then((view) => ({ version, view })) };
    kept.ranking.then(
      () => (kept.state = "made"),
      (error: Error) => {
        kept.state = "failed";
        console.error(`The ranking of the group ${groupId} failed: ${error.message}`);
      },
    );
    this.#kept.set(groupId, kept);
    return kept.ranking;
  }

  /** The version of what `get` gives now. */
  versionOf(groupId: string): string | null {
    return this.#kept.get(groupId)?.version ?? null;
  }

  /** The next `get` tries again what failed. */
  retry(groupId: string): void {
    if (this.#kept.get(groupId)?.state === "failed") this.#kept.delete(groupId);
  }

  close(): void {
    for (const { worker } of this.#threads) void worker.terminate();
  }

  #make(groupId: string): Promise<RankingView> {
    const thread = this.#idle ?? this.#open();
    this.#idle = null;
    const { worker } = thread;
    return new Promise((resolve, reject) => {
      const finish = (end: () => void, isUsable: boolean): void => {
        clearTimeout(timer);
        worker.off("message", onMessage);
        worker.off("exit", onExit);
        if (isUsable && !this.#idle) this.#idle = thread;
        else void worker.terminate();
        end();
      };
      const tooLong = (): void => finish(() => reject(new HttpError(503, "It took too long")), false);
      let timer = setTimeout(tooLong, thread.isReady ? this.#limitMs : START_MS);
      const onMessage = (answer: "ready" | RankingAnswer): void => {
        if (answer === "ready") {
          thread.isReady = true;
          clearTimeout(timer);
          timer = setTimeout(tooLong, this.#limitMs);
        } else if ("view" in answer) finish(() => resolve(answer.view), true);
        else finish(() => reject(new HttpError(409, answer.error)), true);
      };
      const onExit = (): void => finish(() => reject(new HttpError(500, "The ranking broke off")), false);
      worker.on("message", onMessage);
      worker.on("exit", onExit);
      worker.postMessage({ root: this.#root, groupId } satisfies RankingTask);
    });
  }

  #open(): Thread {
    const worker = this.#startWorker();
    const thread: Thread = { worker, isReady: false };
    this.#threads.add(thread);
    worker.unref();
    worker.on("error", (error) => console.error(error));
    worker.on("exit", () => {
      this.#threads.delete(thread);
      if (this.#idle === thread) this.#idle = null;
    });
    return thread;
  }
}
