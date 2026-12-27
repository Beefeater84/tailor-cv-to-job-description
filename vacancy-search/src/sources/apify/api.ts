// The few calls of the Apify API that a search needs. The token leaves this file only in the header of a request.
import { NotStartedError } from "../../collect/index.ts";
import { RequestError, pause, requestJson, withRetries } from "../http.ts";
import type { Fetch, JsonRequest } from "../http.ts";
import { idOf, listOf, numberOf, objectOf, textOf } from "../json.ts";
import type { JsonObject } from "../json.ts";

/** The only host that gets the token. It is no setting: another address would get the token too. */
const API = "https://api.apify.com/v2/";

const ACTOR = "fantastic-jobs~advanced-linkedin-job-search-api";

/** How long Apify itself holds an answer about a run that is not finished; it allows 60 seconds. */
const WAIT_SECONDS = 60;
const TIMEOUT_MS = 90_000;
const MAX_BYTES = 64_000_000;
const ATTEMPTS = 4;

export interface ApifyRun {
  id: string;
  /** READY, RUNNING, SUCCEEDED, FAILED, ... */
  status: string;
  message: string | null;
  datasetId: string | null;
  startedAt: Date | null;
  /** It becomes final some seconds after the run ends. */
  costUsd: number | null;
}

export interface ApifyOptions {
  token: string | null;
  /** Only for tests: answers in place of the API. */
  fetch?: Fetch;
  /** The pause between two questions about one run, and before a failed request is repeated. */
  pauseMs?: number;
}

export interface ApifyApi {
  /** The actor, with its prices. */
  actor(): Promise<JsonObject>;
  /** The price tier of the account, such as "FREE"; null when Apify does not say. */
  tier(): Promise<string | null>;
  budget(): Promise<{ limitUsd: number; usedUsd: number }>;
  /** Starts a paid run. It is not repeated after a failure and cannot be aborted: the run could exist without its id. */
  start(input: JsonObject, maxCostUsd: number): Promise<ApifyRun>;
  /** With `wait` the answer comes when the run ends, or after a minute. */
  run(id: string, options: { wait: boolean; signal: AbortSignal }): Promise<ApifyRun>;
  abort(id: string): Promise<void>;
  /** Records of a dataset with only these fields. */
  items(datasetId: string, options: { offset: number; limit: number; fields: readonly string[]; signal: AbortSignal }): Promise<unknown[]>;
  pause(signal: AbortSignal): Promise<void>;
}

function runOf(answer: unknown): ApifyRun {
  const run = objectOf(objectOf(answer).data);
  const id = textOf(run.id);
  const status = textOf(run.status);
  const startedAt = Date.parse(textOf(run.startedAt) ?? "");
  if (!id || !status) throw new Error("Apify gave an answer about a run without its id or status");
  return {
    id,
    status,
    message: textOf(run.statusMessage),
    datasetId: textOf(run.defaultDatasetId),
    startedAt: Number.isNaN(startedAt) ? null : new Date(startedAt),
    costUsd: numberOf(run.usageTotalUsd),
  };
}

export function openApify({ token, fetch, pauseMs = 2000 }: ApifyOptions): ApifyApi {
  if (token === null) throw new Error("APIFY_TOKEN is not set. Put it into vacancy-search/.env; .env.example shows how.");
  // Sending a broken value would fail with an error that repeats it.
  if (!/^[\w.-]+$/.test(token)) throw new Error("APIFY_TOKEN is not a token: it has characters that a token cannot have.");

  /** What went wrong, with the words of Apify when it gives any. */
  function explain(what: string, error: RequestError): RequestError {
    let detail = "";
    try {
      detail = textOf(objectOf(objectOf(JSON.parse(error.body)).error).message) ?? "";
    } catch {
      // The status is all there is to tell.
    }
    const text = `Apify, ${what}: ${error.message}${detail && `, ${detail}`}`.replaceAll(token!, "***");
    return new RequestError(error.status === 401 ? `${text}. Check APIFY_TOKEN in vacancy-search/.env.` : text, error.status);
  }

  async function send(what: string, path: string, request: Partial<JsonRequest> = {}): Promise<unknown> {
    try {
      return await requestJson(API + path, {
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        ...(fetch && { fetch }),
        ...request,
        headers: { authorization: `Bearer ${token}` },
      });
    } catch (error) {
      throw error instanceof RequestError ? explain(what, error) : error;
    }
  }

  function read(what: string, path: string, signal?: AbortSignal): Promise<unknown> {
    const options = { attempts: ATTEMPTS, pauseMs, ...(signal && { signal }) };
    return withRetries(() => send(what, path, signal && { signal }), options);
  }

  return {
    actor: async () => objectOf(objectOf(await read("price of the actor", `acts/${ACTOR}`)).data),
    async tier() {
      // The answer also has private data of the account: nothing else of it is used.
      const plan = objectOf(objectOf(objectOf(await read("plan of the account", "users/me")).data).plan);
      return textOf(plan.tier) ?? (idOf(plan.id)?.toUpperCase() === "FREE" ? "FREE" : null);
    },
    async budget() {
      const { limits, current } = objectOf(objectOf(await read("monthly budget", "users/me/limits")).data);
      const limitUsd = numberOf(objectOf(limits).maxMonthlyUsageUsd);
      const usedUsd = numberOf(objectOf(current).monthlyUsageUsd);
      if (limitUsd === null || usedUsd === null) throw new Error("Apify did not say how much of the monthly budget is left. Nothing was started.");
      return { limitUsd, usedUsd };
    },
    async start(input, maxCostUsd) {
      let answer: unknown;
      try {
        answer = await send("start of the run", `acts/${ACTOR}/runs?maxTotalChargeUsd=${maxCostUsd}`, { method: "POST", body: input });
        return runOf(answer);
      } catch (error) {
        // 408 is a timeout: the request may have been carried out.
        const isRefused = error instanceof RequestError && error.status !== null && error.status >= 300 && error.status < 500 && error.status !== 408;
        if (isRefused) throw new NotStartedError(error.message, { cause: error });
        const message = `${(error as Error).message}. The run may have started and cost money: look at the runs in the Apify console before you start again.`;
        throw new Error(message, { cause: error });
      }
    },
    run: async (id, { wait, signal }) => runOf(await read("state of the run", `actor-runs/${encodeURIComponent(id)}${wait ? `?waitForFinish=${WAIT_SECONDS}` : ""}`, signal)),
    async abort(id) {
      await withRetries(() => send("abort of the run", `actor-runs/${encodeURIComponent(id)}/abort`, { method: "POST" }), { attempts: ATTEMPTS, pauseMs });
    },
    async items(datasetId, { offset, limit, fields, signal }) {
      const query = `format=json&offset=${offset}&limit=${limit}&fields=${fields.join(",")}`;
      const items = await read("results of the run", `datasets/${encodeURIComponent(datasetId)}/items?${query}`, signal);
      if (!Array.isArray(items)) throw new Error("Apify gave results that are not a list");
      return listOf(items);
    },
    pause: (signal) => pause(pauseMs, signal),
  };
}
