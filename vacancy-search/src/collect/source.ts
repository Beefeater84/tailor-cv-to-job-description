// The interface of a job source. A source asks its site or API and gives postings; it knows nothing about the database,
// the group or what was found before. `openIntake` in `intake.ts` filters and stores what it gives.
import type { FilterUse, FoundCompany, PostingLocation, Range, Salary, SearchFilters, WorkFormat } from "../contract/index.ts";

/** The text of a posting as the source has it. It is turned into Markdown only for a posting that passes the filters. */
export type RawText = { format: "html" | "text"; value: string };

/**
 * One posting of a source. A value the source does not give is `null`. Values that are only wrong in form (a blank
 * text, a range without ends, a date that is not `YYYY-MM-DD`) become `null` later; a posting without an id, a title, a
 * company, a text or a usable URL is skipped.
 */
export interface CollectedPosting {
  /** Id of the posting in the source; it stays the same between runs. */
  source_id: string;
  url: string;
  title: string;
  company: FoundCompany;
  text: RawText;
  /** `country` may be left null: it is then read from `text`. A country the source is not sure of must be null. */
  locations: PostingLocation[] | null;
  language: string | null;
  work_format: WorkFormat | null;
  seniority: string | null;
  years_of_experience: Range | null;
  salary: Salary | null;
  skills: string[] | null;
  published_on: string | null;
  expires_on: string | null;
}

/** A part of the answer of a source, stored as a whole. */
export interface SourcePage {
  postings: CollectedPosting[];
  /**
   * All postings of the companies of this page, when the source has them already; the same list on every page of a
   * company. They only show which paragraphs a company puts into many texts. Without it, the pages up to now show that.
   */
  siblings?: CollectedPosting[];
  /** Records of the answer the source could not read as a posting. */
  skipped: number;
}

export interface SearchRequest {
  filters: SearchFilters;
  /** Ask only for postings since this time; null asks for all that the filters allow. Always null for a free source. */
  since: string | null;
}

/** What a run would do, known before it starts and costs anything. */
export interface SourcePlan {
  /** Every filter that is set is in one list. Those of `by_code` are applied by the intake, not by the source. */
  filter_use: FilterUse;
  /** The most the run can cost, in USD; 0 for a free source. */
  max_cost_usd: number;
  /** The most postings the source is asked for; null when it gives all it has. */
  max_results: number | null;
}

/** Thrown by a paid source when nothing was started and nothing is paid. After any other error a start is possible. */
export class NotStartedError extends Error {
  override name = "NotStartedError";
}

/** What a source tells about a run while it works; each field when it becomes known. */
export interface SourceUpdate {
  /** The id of the run at the source. It must be stored at once: with it an interrupted run is continued. */
  source_run_id?: string;
  /** The cost so far, in USD. The last one told is the cost of the run. */
  cost_usd?: number;
  /** Something that went wrong and does not stop the run, for example a job board that does not answer. */
  warning?: string;
}

export interface CollectRequest extends SearchRequest {
  plan: SourcePlan;
  /** The run at the source to continue, without starting or paying for a new one; null starts one. */
  source_run_id: string | null;
  /** Must be awaited: it ends after the update is stored, which can take minutes when the database is busy. */
  report(update: SourceUpdate): void | Promise<void>;
  signal: AbortSignal;
}

export interface VacancySource {
  /** The `source` of its runs and postings, for example "greenhouse". */
  readonly name: string;
  /** Whether its runs cost money. Such a run needs consent, and asks only for postings that are new since the last one. */
  readonly isPaid: boolean;
  /** Costs nothing. Throws when the source cannot be used, for example without a key. */
  plan(request: SearchRequest): Promise<SourcePlan>;
  /**
   * Gives the postings in pages; the next page is asked for after the one before is stored. A continued run gives its
   * postings again from the first one. Throws when the run fails; what was given before stays stored.
   */
  collect(request: CollectRequest): AsyncIterable<SourcePage>;
}
