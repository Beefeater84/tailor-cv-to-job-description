// What a run of the actor costs at most, from the prices Apify gives for the actor.
import { isObject, listOf, numberOf, objectOf, textOf } from "../json.ts";
import type { JsonObject } from "../json.ts";

const RESULT_EVENT = "apify-default-dataset-item";
const START_EVENT = "apify-actor-start";

export interface ActorPrice {
  startUsd: number;
  resultUsd: number;
  /** Apify does not start a run with a lower limit of its cost. */
  lowestLimitUsd: number;
}

/**
 * The price of an event for this tier. When the tier is not known or has no price of its own, the highest one: the run
 * must not cost more than was said. Null when no price is given.
 */
function eventPrice(event: unknown, tier: string | null): number | null {
  const tiers = new Map<string, number>();
  const prices: number[] = [];
  for (const [name, value] of Object.entries(objectOf(event))) {
    if (/price/i.test(name) && numberOf(value) !== null) prices.push(value as number);
    if (!isObject(value)) continue;
    for (const [tierName, price] of Object.entries(value)) {
      const number = numberOf(isObject(price) ? Object.values(price).find((part) => typeof part === "number") : price);
      if (number !== null) tiers.set(tierName.toUpperCase(), number);
    }
  }
  const own = tier === null ? undefined : tiers.get(tier.toUpperCase());
  const known = own === undefined ? [...tiers.values(), ...prices] : [own];
  return known.length > 0 && known.every((price) => price >= 0) ? Math.max(...known) : null;
}

/** The prices that are valid now. Throws when they cannot be read: a run without a known maximum is not started. */
export function actorPrice(actor: JsonObject, tier: string | null, now: Date): ActorPrice {
  const startOf = (pricing: JsonObject): number => Date.parse(textOf(pricing.startedAt) ?? "") || 0;
  const current = listOf(actor.pricingInfos)
    .map(objectOf)
    .filter((pricing) => startOf(pricing) <= now.getTime())
    .reduce<JsonObject | null>((latest, pricing) => (latest && startOf(latest) > startOf(pricing) ? latest : pricing), null);
  const events = objectOf(objectOf(current?.pricingPerEvent).actorChargeEvents);
  const resultUsd = eventPrice(events[RESULT_EVENT], tier);
  const startUsd = START_EVENT in events ? eventPrice(events[START_EVENT], tier) : 0;
  if (resultUsd === null || startUsd === null) throw new Error("The price of the Apify actor could not be read, so the cost of a run is not known. Nothing was started.");
  return { startUsd, resultUsd, lowestLimitUsd: numberOf(current?.minimalMaxTotalChargeUsd) ?? 0 };
}

/** What this number of results costs, in USD, with the price of the start. */
export function runCost({ startUsd, resultUsd }: ActorPrice, results: number): number {
  // Up to a millionth, so that 1.5100000000000002 is 1.51 and no result is lost by rounding down.
  return Math.ceil((startUsd + resultUsd * results) * 1e6 - 1e-3) / 1e6;
}

/** The most a run with this number of results can cost, in USD. */
export function maxCost(price: ActorPrice, results: number): number {
  return Math.max(price.lowestLimitUsd, runCost(price, results));
}
