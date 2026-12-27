// Types of the contracts, mirroring `contract/*.schema.json`. The meaning of each field is in the schema.

/** Version of every contract of this module, `<major>.<minor>`. */
export const SEARCH_VERSION = "1.0";

export type WorkFormat = "on_site" | "hybrid" | "remote";

/** Both ends are included. `null` is an open end; at least one end is set. */
export interface Range {
  min: number | null;
  max: number | null;
}

/** What to search for. A filter that is not set is `null`. */
export interface SearchFilters {
  schema_version: typeof SEARCH_VERSION;
  titles_include: string[];
  titles_exclude: string[] | null;
  countries: string[] | null;
  work_formats: WorkFormat[] | null;
  company_size: Range | null;
  years_of_experience: Range | null;
  languages: string[] | null;
  posted_within_days: number | null;
  companies_exclude: string[] | null;
  exclude_agencies: true | null;
  limit: number;
}

export type FilterName = Exclude<keyof SearchFilters, "schema_version">;

export interface FoundCompany {
  name: string;
  website: string | null;
  size: Range | null;
  industry: string | null;
  is_agency: boolean | null;
}

export interface Salary extends Range {
  currency: string;
  period: "hour" | "day" | "week" | "month" | "year";
}

export interface PostingLocation {
  text: string;
  city: string | null;
  country: string | null;
}

/** `source` and `source_id` together identify a posting. */
export interface PostingRef {
  source: string;
  source_id: string;
}

/** One publication of a vacancy. */
export interface Posting extends PostingRef {
  url: string;
  locations: PostingLocation[] | null;
  published_on: string | null;
  expires_on: string | null;
}

export interface FoundVacancy {
  schema_version: typeof SEARCH_VERSION;
  id: string;
  title: string;
  company: FoundCompany;
  /** Markdown. */
  description: string;
  /** The one of `postings` that gave `description`. */
  description_posting: PostingRef;
  language: string | null;
  work_format: WorkFormat | null;
  seniority: string | null;
  years_of_experience: Range | null;
  salary: Salary | null;
  skills: string[] | null;
  first_seen_at: string;
  last_seen_at: string;
  postings: Posting[];
}

export type RunState = "queued" | "running" | "succeeded" | "failed";

/** Where each set filter is applied. */
export interface FilterUse {
  by_source: FilterName[] | null;
  by_code: FilterName[] | null;
  not_applied: FilterName[] | null;
}

export interface RunCounts {
  received: number;
  new: number;
  known: number;
  added: number;
  dropped: number;
  over_limit: number;
  skipped: number;
}

/** One request to one source. */
export interface SearchRun {
  schema_version: typeof SEARCH_VERSION;
  id: string;
  source: string;
  source_run_id: string | null;
  filters: SearchFilters;
  filter_use: FilterUse;
  max_results: number | null;
  state: RunState;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  counts: RunCounts | null;
  max_cost_usd: number;
  cost_usd: number | null;
  error: string | null;
}

/** Where the found vacancies of a group come from. */
export type GroupSource =
  | { id: string; kind: "filters"; filters: SearchFilters; example_vacancy_ids: null }
  | { id: string; kind: "examples"; filters: SearchFilters; example_vacancy_ids: string[] };

/** The filters that can be read out of example vacancies. */
export type ProposedFilters = Pick<SearchFilters, "titles_include" | "titles_exclude" | "countries" | "work_formats" | "company_size" | "years_of_experience" | "languages">;

/** Filters that a model has read out of the vacancies of a group. */
export interface FilterProposal {
  schema_version: typeof SEARCH_VERSION;
  filters: ProposedFilters;
  /** With a filter that is null: what was seen and why it stays open, or null when there is nothing to say. */
  reasons: { titles_include: string } & Record<Exclude<keyof ProposedFilters, "titles_include">, string | null>;
  summary: string;
  examples: { vacancy_id: string; sha256: string }[];
  titles_not_met: { vacancy_id: string; reason: string }[] | null;
  read: { vacancy_id: string; filter: "countries" | "work_formats" | "company_size" | "years_of_experience" | "languages"; quote: string }[] | null;
  proposed_at: string;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
}

/** What the candidate decided about a found vacancy in a group. */
export type FoundMark =
  | { found_vacancy_id: string; mark: "new" | "hidden"; vacancy_id: null }
  | { found_vacancy_id: string; mark: "taken"; vacancy_id: string };

export interface GroupSearch {
  schema_version: typeof SEARCH_VERSION;
  group_id: string;
  sources: GroupSource[] | null;
  found: FoundMark[] | null;
}

/** What the ranking knows about the candidate. `null`: the profile does not say, which is not a "no". */
export interface CandidateSummary {
  schema_version: typeof SEARCH_VERSION;
  target_roles: string[] | null;
  skills: CandidateSkill[] | null;
  languages: { name: string; level: "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "native" }[] | null;
  /** Free texts of the profile. */
  places: { apply: string[] | null; current: string | null; relocation: string | null };
  work_formats: WorkFormat[] | null;
  years_of_experience: number | null;
}

export interface CandidateSkill {
  name: string;
  /** backed: work or a decision of the candidate stands behind it. named: the profile only names it. */
  state: "backed" | "named";
}

export type FitBand = "good" | "possible" | "poor";

/** What a model said about a found vacancy of a group. */
export interface Assessment {
  schema_version: typeof SEARCH_VERSION;
  found_vacancy_id: string;
  fit: FitBand;
  reason: string;
  covered: { requirement: string; quote: string; profile_refs: string[] }[] | null;
  missing: { requirement: string; quote: string }[] | null;
  restrictions: AssessedRestriction[] | null;
  vacancy_sha256: string;
  candidate_sha256: string;
  assessed_at: string;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
}

export interface AssessedRestriction {
  kind: "country" | "right_to_work" | "language" | "relocation" | "other";
  text: string;
  quote: string;
  stops: "yes" | "no" | "unknown";
  /** What in the profile says so; null exactly when `stops` is unknown. */
  profile_refs: string[] | null;
}
