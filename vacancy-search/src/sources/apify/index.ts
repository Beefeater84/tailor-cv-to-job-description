// LinkedIn as a job source, through a paid actor of Apify. A run is started once; its results can be read again for free.
import { NotStartedError } from "../../collect/index.ts";
import type { CollectRequest, SourcePage, VacancySource } from "../../collect/index.ts";
import { openApify } from "./api.ts";
import type { ApifyApi, ApifyOptions, ApifyRun } from "./api.ts";
import { actorInput } from "./input.ts";
import { FIELDS, postingOf } from "./posting.ts";
import { actorPrice, maxCost, runCost } from "./price.ts";

const PAGE_SIZE = 100;

/** The states of a run that goes on. Any other one is an end. */
const GOING_ON = new Set(["READY", "RUNNING", "TIMING-OUT", "ABORTING"]);

/** How often the cost is asked for again until it is final. */
const COST_CHECKS = 10;

export interface ApifySourceOptions extends ApifyOptions {
  /** Only for tests: the time now. */
  now?: () => Date;
}

/** Throws when the run could cost more than is left. Nobody else checks: Apify would start it and stop it in the middle. */
async function checkBudget(api: ApifyApi, maxCostUsd: number): Promise<void> {
  const { limitUsd, usedUsd } = await api.budget();
  const left = Math.max(0, limitUsd - usedUsd);
  if (maxCostUsd <= left) return;
  throw new Error(
    `The run can cost up to ${maxCostUsd.toFixed(2)} USD, and only ${left.toFixed(2)} USD of the monthly budget at Apify is left ` +
      `(${usedUsd.toFixed(2)} of ${limitUsd.toFixed(2)} USD is used). Nothing was started. A lower limit of results makes the run cheaper.`,
  );
}

/** Stops the run at Apify, so that it costs nothing more. Gives why that failed, or null: there is an error to throw already. */
async function stop(api: ApifyApi, id: string): Promise<string | null> {
  try {
    await api.abort(id);
    return null;
  } catch (error) {
    return `The run ${id} could not be aborted and may go on at Apify: ${(error as Error).message}`;
  }
}

async function waitForEnd(api: ApifyApi, started: ApifyRun, { report, signal }: CollectRequest): Promise<ApifyRun> {
  let run = started;
  try {
    while (GOING_ON.has(run.status)) {
      signal.throwIfAborted();
      run = await api.run(run.id, { wait: true, signal });
      if (GOING_ON.has(run.status)) await api.pause(signal);
    }
    return run;
  } catch (error) {
    if (signal.aborted) {
      const warning = await stop(api, run.id);
      if (warning) await report({ warning });
      throw signal.reason;
    }
    throw new Error(`${(error as Error).message}. The run ${run.id} may go on at Apify; continue it to get its results.`, { cause: error });
  }
}

/**
 * What the run costs at least by its results. Apify's own number is only the price of the start for some seconds after
 * the end, and nothing in the answer says that it is not final. Null when the price cannot be read.
 */
async function costOfResults(api: ApifyApi, run: ApifyRun, results: number, now: Date): Promise<number | null> {
  try {
    const [actor, tier] = await Promise.all([api.actor(), api.tier()]);
    // The price at the time of the run: a continued one can be old.
    return runCost(actorPrice(actor, tier, run.startedAt ?? now), results);
  } catch {
    return null;
  }
}

/** Tells the cost of an ended run: what Apify says when it has counted the results, and never less than they cost. */
async function reportCost(api: ApifyApi, ended: ApifyRun, results: number, { plan, report, signal }: CollectRequest, now: Date): Promise<void> {
  const price = await costOfResults(api, ended, results, now);
  // Apify stops a run at its maximum. Without a price, only the maximum is certainly not too low.
  const least = Math.min(price ?? plan.max_cost_usd, plan.max_cost_usd);
  let run = ended;
  for (let check = 0; check < COST_CHECKS; check++) {
    await api.pause(signal);
    const next = await api.run(run.id, { wait: false, signal });
    const isFinal = next.costUsd !== null && next.costUsd === run.costUsd && next.costUsd >= least - 1e-9;
    run = next;
    if (isFinal) return report({ cost_usd: next.costUsd! });
  }
  const warning =
    price === null
      ? `The price of the run ${run.id} could not be read. Its maximum is recorded; the Apify console has the real cost.`
      : `Apify has not counted the cost of the run ${run.id} yet. It is calculated from the price of the ${results} results.`;
  await report({ cost_usd: Math.max(least, run.costUsd ?? 0), warning });
}

export function createApifySource({ now = () => new Date(), ...options }: ApifySourceOptions): VacancySource {
  return {
    name: "linkedin",
    isPaid: true,

    async plan(request) {
      const { results, filterUse } = actorInput(request, now());
      const api = openApify(options);
      const [actor, tier] = await Promise.all([api.actor(), api.tier()]);
      const max_cost_usd = maxCost(actorPrice(actor, tier, now()), results);
      await checkBudget(api, max_cost_usd);
      return { filter_use: filterUse, max_cost_usd, max_results: results };
    },

    async *collect(request): AsyncGenerator<SourcePage> {
      const { plan, source_run_id, report, signal } = request;
      const api = openApify(options);
      let run: ApifyRun;
      if (source_run_id === null) {
        // Again, because another run may have used the budget since the plan.
        try {
          await checkBudget(api, plan.max_cost_usd);
        } catch (error) {
          throw new NotStartedError((error as Error).message, { cause: error });
        }
        signal.throwIfAborted();
        run = await api.start(actorInput(request, now()).input, plan.max_cost_usd);
        try {
          await report({ source_run_id: run.id });
        } catch (error) {
          // Nobody could continue it.
          const problem = await stop(api, run.id);
          throw new Error(`The id of the run ${run.id} at Apify could not be stored: ${(error as Error).message}. ${problem ?? "The run was aborted at Apify"}`, { cause: error });
        }
      } else {
        run = await api.run(source_run_id, { wait: false, signal });
      }
      run = await waitForEnd(api, run, request);

      // A run that failed or was aborted has what it found before, and that is paid for.
      let received = 0;
      for (let isLast = run.datasetId === null; !isLast; ) {
        const records = await api.items(run.datasetId!, { offset: received, limit: PAGE_SIZE, fields: FIELDS, signal });
        received += records.length;
        isLast = records.length < PAGE_SIZE;
        const postings = records.flatMap((record) => postingOf(record) ?? []);
        if (records.length > 0) yield { postings, skipped: records.length - postings.length };
      }
      await reportCost(api, run, received, request, now());
      if (run.status !== "SUCCEEDED") {
        throw new Error(`The run ${run.id} at Apify ended as ${run.status}${run.message ? `: ${run.message}` : ""}. The ${received} results it had were read.`);
      }
    },
  };
}
