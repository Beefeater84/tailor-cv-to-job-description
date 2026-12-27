// Builds the vacancy contract (`vacancy.json`) from the extracted fields and serializes it.
import type { DocumentSource } from "../rules/render.ts";
import type { ExtractedFields, ExtractionMethod } from "../rules/types.ts";

/**
 * Version of the contract this module writes, `<major>.<minor>`. It stays 1.0: version 1.1 only adds `api`, which this
 * module never writes, and another version would make the stored analyses of its vacancies stale.
 */
export const CONTRACT_VERSION = "1.0";

/** The keys that are the same in every version. */
interface VacancyFields {
  source_url: string;
  site: string;
  /** ISO 8601 date-time of the fetch. */
  fetched_at: string;
  title: string | null;
  company: string | null;
  hiring_manager: string | null;
  /** Markdown. */
  company_description: string | null;
  /** Never an empty list. */
  tags: string[] | null;
  /** Markdown, never empty. */
  description: string;
}

/** Vacancy contract v1.0, as this module writes it. */
export interface WrittenContract extends VacancyFields {
  schema_version: typeof CONTRACT_VERSION;
  extracted_by: ExtractionMethod;
}

/** Vacancy contract, any version. Every key is always present; `null` means the source has no value. */
export type VacancyContract = WrittenContract | (VacancyFields & { schema_version: "1.1"; extracted_by: ExtractionMethod | "api" });

/** Metadata of the contract that does not come from the page. */
export interface ContractSource extends DocumentSource {
  /** When the page was fetched, ISO 8601 date-time. Passed in by the caller so the output is deterministic. */
  fetchedAt: string;
}

/** Trimmed text, or null when absent or blank. */
function textOrNull(value: string | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/**
 * Builds the contract from the extracted fields, with keys in contract order.
 * Absent or blank fields become `null`, an empty tag list becomes `null`; text is trimmed as in `vacancy.md`.
 * Does not validate: pass the result to `validateContract`.
 */
export function buildContract(fields: ExtractedFields, source: ContractSource): WrittenContract {
  // Insertion order is the serialized key order.
  return {
    schema_version: CONTRACT_VERSION,
    source_url: source.sourceUrl,
    site: source.site,
    extracted_by: source.method,
    fetched_at: source.fetchedAt,
    title: textOrNull(fields.title),
    company: textOrNull(fields.company),
    hiring_manager: textOrNull(fields.hiring_manager),
    company_description: textOrNull(fields.company_description),
    tags: fields.tags && fields.tags.length > 0 ? [...fields.tags] : null,
    description: fields.description.trim(),
  };
}

/** The bytes of `vacancy.json`: two-space indented JSON with a trailing newline. */
export function serializeContract(contract: VacancyContract): string {
  return `${JSON.stringify(contract, null, 2)}\n`;
}
