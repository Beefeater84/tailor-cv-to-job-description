// Helpers for tests: a temporary copy of the example data and the drafts inside it.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ContractError } from "../contract/index.ts";
import type { AnalysisDraft, FactOrigin, Vacancy, VacancyAnalysis } from "../contract/index.ts";

export const EXAMPLE_ROOT = fileURLToPath(new URL("../../contract/examples/data", import.meta.url));
export const GROUP = "senior-frontend-shops";
export const NIMBUS = "nimbus-shop-senior-frontend-engineer-cb70d32f51";
export const PAPERLANE = "paperlane-frontend-engineer-checkout-76736fabd3";
export const ORBIT = "jobs-example-com-826daecf43";
/** Saved and analysed, but not in the group. */
export const KESTREL = "kestrel-market-senior-ui-engineer-77acb355b6";

// Files as loosely typed objects, so tests can break them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;

/** An empty data root that is deleted after the test. */
export function emptyRoot(t: { after(run: () => void): void }): string {
  const root = mkdtempSync(join(tmpdir(), "tailor-cv-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A copy of the example data that is deleted after the test. Its CV is not checked yet: the example report is left out. */
export function exampleRoot(t: { after(run: () => void): void }): string {
  const root = emptyRoot(t);
  cpSync(EXAMPLE_ROOT, root, { recursive: true });
  rmSync(join(root, "groups", GROUP, "report.json"), { force: true });
  return root;
}

/** The draft a model would give for this analysis: no answers of the candidate. */
export function analysisDraft(analysis: VacancyAnalysis): AnalysisDraft {
  const { seniority, company_context, requirements, responsibilities, keywords } = analysis;
  const { areas_of_work, industry, market_types, languages, technical_role, ai_role, problems } = analysis;
  const asProposal = <T extends { origin: FactOrigin }>(fact: T): T =>
    fact.origin.kind === "vacancy" ? fact : { ...fact, origin: { kind: "proposal", quote: fact.origin.quote, date: null } };
  return {
    seniority: seniority && asProposal(seniority),
    company_context: company_context && asProposal(company_context),
    requirements: requirements.map((r) => (r.priority_source === "candidate" ? { ...r, priority_source: "stated" } : r)),
    responsibilities,
    keywords,
    areas_of_work,
    industry: industry && asProposal(industry),
    market_types: market_types && asProposal(market_types),
    languages,
    technical_role,
    ai_role,
    problems: problems?.map(asProposal) ?? null,
  };
}

/** A small valid vacancy. */
export function vacancy(change: Partial<Vacancy> = {}): Vacancy {
  return {
    schema_version: "1.0",
    source_url: "https://jobs.example.com/new/1",
    site: "jobs.example.com",
    extracted_by: "rule",
    fetched_at: "2026-10-23T08:00:00.000Z",
    title: "Engineer",
    company: "Sample Works",
    hiring_manager: null,
    company_description: null,
    tags: null,
    description: "We need TypeScript.",
    ...change,
  };
}

/** The violations of a ContractError. */
export function violationsOf(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof ContractError) return error.violations;
    throw error;
  }
  throw new Error("nothing was rejected");
}
