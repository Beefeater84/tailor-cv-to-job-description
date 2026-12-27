// The job sources a search can ask.
import { createApifySource } from "./apify/index.ts";
import { createBoardSources } from "./boards/index.ts";

export { createApifySource } from "./apify/index.ts";
export type { ApifySourceOptions } from "./apify/index.ts";
export { createBoardSource, createBoardSources } from "./boards/index.ts";
export type { BoardOptions } from "./boards/index.ts";

/** The names of all sources, and which of them cost money. Needs no key and asks nobody. */
export function listSources(): { name: string; is_paid: boolean }[] {
  return [createApifySource({ token: null }), ...createBoardSources({ dataRoot: "" })].map(({ name, isPaid }) => ({ name, is_paid: isPaid }));
}
