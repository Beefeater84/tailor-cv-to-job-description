// Helpers for tests of runs and commands: a data root with a group, and sources that ask nobody.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CollectRequest, SourcePage, VacancySource } from "../collect/index.ts";
import { emptyRoot } from "../storage/testing.ts";

export function writeGroup(root: string, id: string, vacancyIds: string[] | null = null, createdAt = "2026-12-01T09:00:00.000Z"): void {
  mkdirSync(join(root, "groups", id), { recursive: true });
  writeFileSync(join(root, "groups", id, "group.json"), JSON.stringify({ schema_version: "1.0", id, name: "Group A", created_at: createdAt, updated_at: createdAt, vacancy_ids: vacancyIds }));
}

export function rootWithGroup(t: Parameters<typeof emptyRoot>[0]): ReturnType<typeof emptyRoot> {
  const place = emptyRoot(t);
  writeGroup(place.root, "group-a");
  return place;
}

export interface FakeSource extends VacancySource {
  /** Every call of `collect`. */
  asked: CollectRequest[];
}

export function fakeSource(name: string, cost: number, collect: (request: CollectRequest) => AsyncIterable<SourcePage>): FakeSource {
  const asked: CollectRequest[] = [];
  return {
    name,
    isPaid: cost > 0,
    asked,
    plan: () => Promise.resolve({ filter_use: { by_source: null, by_code: ["titles_include", "limit"], not_applied: null }, max_cost_usd: cost, max_results: cost > 0 ? 10 : null }),
    collect(request) {
      asked.push(request);
      return collect(request);
    },
  };
}

/** A free source that gives these pages. */
export function freeSource(name: string, ...pages: SourcePage[]): FakeSource {
  return fakeSource(name, 0, async function* ({ report }) {
    await report({ cost_usd: 0 });
    yield* pages;
  });
}

/** A paid source that gives these pages and tells its id and cost. */
export function paidSource(name: string, cost: number, ...pages: SourcePage[]): FakeSource {
  return fakeSource(name, cost, async function* ({ source_run_id, report }) {
    if (source_run_id === null) await report({ source_run_id: `remote-${name}` });
    yield* pages;
    await report({ cost_usd: cost / 2 });
  });
}
