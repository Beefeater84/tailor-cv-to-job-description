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

/** Null without a profile. The hash is of the brief, all that a model is given about the candidate. */
export function readCandidate(root: string, now = new Date()): GroupCandidate | null {
  const profile = readProfile(root);
  if (!profile) return null;
  const brief = candidateBrief(profile, now);
  return { summary: candidateSummary(profile, now), brief, sha256: candidateHash(brief) };
}
