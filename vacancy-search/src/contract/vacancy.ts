// Turns a found vacancy into the vacancy contract of the vacancy reader, which the CV writer takes into a group.
// The schema is `vacancy-reader/contract/vacancy.schema.json`; the types are a copy, modules share no code.
import { siteOf } from "./site.ts";
import type { FoundVacancy } from "./types.ts";

/** `vacancy.json` as this module writes it: version 1.1, which added `extracted_by: api`. */
export interface VacancyContract {
  schema_version: "1.1";
  source_url: string;
  /** The host of `source_url` without `www.`, lowercased. */
  site: string;
  extracted_by: "api";
  fetched_at: string;
  title: string;
  company: string;
  hiring_manager: null;
  company_description: null;
  tags: string[] | null;
  /** Markdown. */
  description: string;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The vacancy contract of a valid found vacancy. The URL is the one of the posting that gave the text, so that
 * the candidate sees at the URL what the CV is written for. The text is only trimmed: it is Markdown already, and the writer checks quotes against it word for word.
 */
export function toVacancyContract(found: FoundVacancy): VacancyContract {
  const { source, source_id } = found.description_posting;
  const posting = found.postings.find((other) => other.source === source && other.source_id === source_id);
  const site = posting ? siteOf(posting.url) : null;
  if (!posting || !site) throw new TypeError(`The found vacancy "${found.id}" is not valid: it has no posting with a usable URL for its text`);
  // The order of the keys is the one of the contract.
  return {
    schema_version: "1.1",
    source_url: posting.url,
    site,
    extracted_by: "api",
    fetched_at: found.last_seen_at,
    title: oneLine(found.title),
    company: oneLine(found.company.name),
    hiring_manager: null,
    company_description: null,
    tags: found.skills ? found.skills.map(oneLine) : null,
    description: found.description.trim(),
  };
}
