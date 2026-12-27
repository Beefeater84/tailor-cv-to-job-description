// The candidate for the ranking: the summary for the quick fit, and what a model gets to read.
import { briefRefs, candidateBrief, candidateSummary } from "../../../tailor-cv/src/profile/index.ts";
import type { CandidateBrief } from "../../../tailor-cv/src/profile/index.ts";
import { readProfile } from "../../../tailor-cv/src/storage/index.ts";
import { candidateHash } from "../../../vacancy-search/src/rank/index.ts";
import type { RankingCandidate } from "../../../vacancy-search/src/rank/index.ts";

export { briefRefs };
export type { CandidateBrief };

export interface GroupCandidate extends RankingCandidate {
  brief: CandidateBrief;
}

/**
 * Of all that a model is given about the candidate, except the years of work: they grow with time alone, and the dates they
 * are counted from are in the brief.
 */
export const briefHash = (brief: CandidateBrief): string => candidateHash({ ...brief, total_years: null });

/** Null without a profile. */
export function readCandidate(root: string, now = new Date()): GroupCandidate | null {
  const profile = readProfile(root);
  if (!profile) return null;
  const brief = candidateBrief(profile, now);
  return { summary: candidateSummary(profile, now), brief, sha256: briefHash(brief) };
}

/** What a person knows the units of the brief by. An achievement is named by its project. */
export function refNames({ person, search, jobs, projects_outside_jobs, skills, skills_only_named, languages, qualifications, certifications }: CandidateBrief): Map<string, string> {
  const projects = [...(jobs ?? []).flatMap((job) => job.projects ?? []), ...(projects_outside_jobs ?? [])];
  return new Map([
    [person.ref, person.title ?? "your title"],
    [search.ref, "what you look for"],
    ...(jobs ?? []).map(({ ref, company }) => [ref, company] as const),
    ...projects.flatMap(({ ref, name, achievements = [] }) => [[ref, name] as const, ...achievements.map((achievement) => [achievement.ref, name] as const)]),
    ...Object.entries(skills ?? {}),
    ...Object.entries(skills_only_named ?? {}),
    ...(languages ?? []).map(({ ref, name, level }) => [ref, `${name} (${level})`] as const),
    ...(qualifications ?? []).map(({ ref, title }) => [ref, title] as const),
    ...(certifications ?? []).map(({ ref, name }) => [ref, name] as const),
  ]);
}

/** The hash of the candidate of now, null without a profile, or why it cannot be read. For noticing a change. */
export function candidateState(root: string): { sha256: string | null; problem: string | null } {
  try {
    return { sha256: readCandidate(root)?.sha256 ?? null, problem: null };
  } catch (error) {
    return { sha256: null, problem: (error as Error).message };
  }
}
