// Makes rankings in a thread of its own: a large group takes most of a second, and the server must answer meanwhile.
import { parentPort } from "node:worker_threads";
import { openStore } from "../../../vacancy-search/src/storage/index.ts";
import { rankingView } from "./view.ts";
import type { RankingView } from "./view.ts";

export interface RankingTask {
  root: string;
  groupId: string;
}

/** Before the first answer the thread says "ready" once. */
export type RankingAnswer = { view: RankingView } | { error: string };

function answer({ root, groupId }: RankingTask): RankingAnswer {
  try {
    const store = openStore(root);
    try {
      return { view: rankingView(store, root, groupId) };
    } finally {
      store.close();
    }
  } catch (error) {
    return { error: (error as Error).message };
  }
}

parentPort!.on("message", (task: RankingTask) => parentPort!.postMessage(answer(task)));
parentPort!.postMessage("ready");
