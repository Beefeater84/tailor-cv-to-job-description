// The candidate as the ranking of found vacancies needs it: skills, languages, places, work formats, roles and years. No
// name and no contacts. The shape is the contract `vacancy-search/contract/candidate.schema.json`, which is checked there.
import type { CandidateProfile, Language, Search } from "../contract/index.ts";
import { isBacked } from "./changes.ts";
import { computeFacts } from "./computed.ts";

export interface CandidateSummary {
  schema_version: "1.0";
  target_roles: string[] | null;
  /** backed: a job, a project or a decision of the candidate stands behind it. named: the profile only names it. */
  skills: { name: string; state: "backed" | "named" }[] | null;
  languages: Pick<Language, "name" | "level">[] | null;
  /** The texts of the profile as they are: the ranking finds the countries in them. */
  places: { apply: string[] | null; current: string | null; relocation: string | null };
  work_formats: Search["work_formats"];
  years_of_experience: number | null;
}

const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);
const unique = <T>(list: T[] | null): T[] | null => list && orNull([...new Set(list)]);

/** `now`: a job that goes on counts up to this day. A value the profile does not have is null, never a guess. */
export function candidateSummary(profile: CandidateProfile, now: Date): CandidateSummary {
  const { target_roles, apply_locations, relocation, region, work_formats, current_city } = profile.search;
  const states = new Map<string, "backed" | "named">();
  for (const skill of profile.skills ?? []) if (states.get(skill.name) !== "backed") states.set(skill.name, isBacked(skill, profile) ? "backed" : "named");
  return {
    schema_version: "1.0",
    target_roles: unique(target_roles),
    skills: orNull([...states].map(([name, state]) => ({ name, state }))),
    languages: orNull([...new Map((profile.languages ?? []).map(({ name, level }) => [name, { name, level }])).values()]),
    // The region is the wider answer to the same question; it counts only when no places are named.
    places: { apply: unique(apply_locations) ?? (region === null ? null : [region]), current: current_city, relocation },
    work_formats: unique(work_formats),
    years_of_experience: computeFacts(profile, { now, gapMonths: 0 }).total_years,
  };
}
