// Helpers for tests: a temporary data root, an open store in it and the examples of the contracts.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foundVacancyId } from "../contract/index.ts";
import type { Assessment, FilterProposal, FoundVacancy, GroupSearch, Posting, SearchRun } from "../contract/index.ts";
import { openStore } from "./index.ts";
import type { Store } from "./index.ts";

interface TestContext {
  after(run: () => void): void;
}

export function example(name: "found-vacancy"): FoundVacancy;
export function example(name: "run"): SearchRun;
export function example(name: "group-search"): GroupSearch;
export function example(name: "assessment"): Assessment;
export function example(name: "proposal"): FilterProposal;
export function example(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../contract/examples/${name}.example.json`, import.meta.url), "utf8"));
}

/** A data root that is deleted after the test, after `stores` opened in it are closed: Windows keeps open files. */
export function emptyRoot(t: TestContext): { root: string; open: () => Store } {
  const root = mkdtempSync(join(tmpdir(), "vacancy-search-"));
  const stores: Store[] = [];
  t.after(() => {
    for (const { db } of stores) if (db.isOpen) db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    open: () => {
      const store = openStore(root);
      stores.push(store);
      return store;
    },
  };
}

export function emptyStore(t: TestContext): Store {
  return emptyRoot(t).open();
}

/** A small valid found vacancy of an invented company, with one posting; the first posting gave the text. */
export function foundVacancy(company: string, change: Partial<FoundVacancy> = {}): FoundVacancy {
  const id = foundVacancyId(company, "Engineer");
  const { source, source_id } = change.postings?.[0] ?? posting(id);
  return {
    schema_version: "1.0",
    id,
    title: "Engineer",
    company: { name: company, website: null, size: null, industry: null, is_agency: null },
    description: "We need TypeScript.",
    description_posting: { source, source_id },
    language: null,
    work_format: null,
    seniority: null,
    years_of_experience: null,
    salary: null,
    skills: null,
    first_seen_at: "2026-12-10T09:00:00.000Z",
    last_seen_at: "2026-12-10T09:00:00.000Z",
    postings: [posting(id)],
    ...change,
  };
}

export function posting(source_id: string, change: Partial<Posting> = {}): Posting {
  return { source: "greenhouse", source_id, url: `https://jobs.example/${source_id}`, locations: null, published_on: null, expires_on: null, ...change };
}
