// The rankings the server keeps: one for each group, made again only when its version has changed.
import { Worker } from "node:worker_threads";
import { HttpError } from "./http.ts";
import type { RankingView } from "./rank/index.ts";
import type { RankingAnswer, RankingTask } from "./rank/worker.ts";

export class Rankings {
  readonly #root: string;
  readonly #kept = new Map<string, { version: string; view: Promise<RankingView> }>();
  readonly #open = new Map<number, { resolve: (view: RankingView) => void; reject: (error: Error) => void }>();
  #worker: Worker | null = null;
  #number = 0;

  constructor(root: string) {
    this.#root = root;
  }

  /** `version` is of the state before this call, so a change in between only makes the next one be made again. */
  get(groupId: string, version: string): Promise<RankingView> {
    const kept = this.#kept.get(groupId);
    if (kept?.version === version) return kept.view;
    const view = this.#make(groupId);
    const entry = { version, view };
    this.#kept.set(groupId, entry);
    view.catch(() => {
      if (this.#kept.get(groupId) === entry) this.#kept.delete(groupId);
    });
    return view;
  }

  close(): void {
    void this.#worker?.terminate();
  }

  #make(groupId: string): Promise<RankingView> {
    return new Promise((resolve, reject) => {
      const number = ++this.#number;
      this.#open.set(number, { resolve, reject });
      this.#start().postMessage({ number, root: this.#root, groupId } satisfies RankingTask);
    });
  }

  /** Started with the first question, and again when it broke off. */
  #start(): Worker {
    if (this.#worker) return this.#worker;
    const worker = new Worker(new URL("./rank/worker.ts", import.meta.url));
    worker.unref();
    worker.on("message", (answer: RankingAnswer) => {
      const asked = this.#open.get(answer.number);
      this.#open.delete(answer.number);
      if ("view" in answer) asked?.resolve(answer.view);
      else asked?.reject(new HttpError(409, answer.error));
    });
    worker.on("error", (error) => console.error(error));
    worker.on("exit", () => {
      this.#worker = null;
      for (const { reject } of this.#open.values()) reject(new HttpError(500, "The ranking broke off, see the window of the server"));
      this.#open.clear();
    });
    return (this.#worker = worker);
  }
}
