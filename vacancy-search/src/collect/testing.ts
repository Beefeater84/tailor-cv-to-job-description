// Helpers for tests of collection: a posting of an invented company and long texts.
import type { RunCounts, SearchFilters } from "../contract/index.ts";
import type { CollectedPosting } from "./source.ts";

export function searchFilters(change: Partial<SearchFilters> = {}): SearchFilters {
  return {
    schema_version: "1.0",
    titles_include: ["Engineer"],
    titles_exclude: null,
    countries: null,
    work_formats: null,
    company_size: null,
    years_of_experience: null,
    languages: null,
    posted_within_days: null,
    companies_exclude: null,
    exclude_agencies: null,
    limit: 100,
    ...change,
  };
}

/** The counts of a run; what is left out is 0. */
export function runCounts(change: Partial<RunCounts>): RunCounts {
  return { received: 0, new: 0, known: 0, added: 0, dropped: 0, over_limit: 0, skipped: 0, ...change };
}

export function collected(source_id: string, change: Partial<CollectedPosting> = {}): CollectedPosting {
  return {
    source_id,
    url: `https://jobs.example/${source_id}`,
    title: "Engineer",
    company: { name: "Acorn", website: null, size: null, industry: null, is_agency: null },
    text: { format: "text", value: "We need TypeScript." },
    locations: null,
    language: null,
    work_format: null,
    seniority: null,
    years_of_experience: null,
    salary: null,
    skills: null,
    published_on: null,
    expires_on: null,
    ...change,
  };
}

export function at(text: string, country: string | null = null): { text: string; city: null; country: string | null } {
  return { text, city: null, country };
}

const COMPANY = "Acorn makes software for small harbours. We work in teams of five and share what we learn every week.";

/** Two openings of one company with one title: only the words about the company are the same. */
export const BILLING = `${COMPANY}

You will own the billing service: invoices, refunds, taxes and the monthly reports for accountants in nine countries.

- Five years with Java and PostgreSQL
- Knowledge of payment providers and double entry bookkeeping
- Care for exact numbers, audits and slow careful migrations`;

export const MAPS = `${COMPANY}

You will draw the live sea map in the browser, with thousands of moving ships, tides, weather layers and offline mode.

- Strong TypeScript, WebGL and geometry
- Experience with tiles, projections and mobile performance
- An eye for colour, motion and good typography on small screens`;

/** The billing opening as another city publishes it. */
export const BILLING_PORTO = BILLING.replace("You will own", "Our office is in Porto, near the river. You will own");
