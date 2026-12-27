// The ranking of found vacancies and the market map, by code alone.
import { validateCandidate } from "../contract/index.ts";
import type { Assessment, CandidateSummary, FoundMark } from "../contract/index.ts";
import { listFound } from "../run/index.ts";
import { listAssessments } from "../storage/index.ts";
import type { MarkedVacancy, Store } from "../storage/index.ts";
import { changesSince } from "./current.ts";
import type { AssessmentChanges } from "./current.ts";
import { byFit, fitTo } from "./fit.ts";
import type { QuickFit } from "./fit.ts";
import { marketMap } from "./market.ts";
import type { MarketMap } from "./market.ts";
import { askedSkills, candidateSkills, tagSkills } from "./skills.ts";
import type { NamedSkills } from "./skills.ts";
import { newVocabulary } from "./vocabulary.ts";
import type { KnownSkill } from "./vocabulary.ts";

export interface RankedVacancy {
  found_vacancy_id: string;
  mark: FoundMark["mark"];
  /** An estimate by code; null without a candidate. */
  fit: QuickFit | null;
}

export interface Ranking {
  /** All given vacancies, also the hidden ones: the best fit first, equal ones in the given order. Without a candidate, in the given order. */
  vacancies: RankedVacancy[];
  market: MarketMap;
}

/**
 * Ranks found vacancies. The fit of a vacancy depends only on itself and the candidate; only the market map looks at all
 * of them. Throws ContractError when the candidate summary is not valid.
 */
export function rankVacancies(found: MarkedVacancy[], candidate: CandidateSummary | null): Ranking {
  const vocabulary = newVocabulary();
  const summary = candidate && validateCandidate(candidate);
  // The profile first: its skills keep the name that the candidate knows.
  const states = candidateSkills(vocabulary, summary?.skills ?? []);
  // All tags before the first text, so that a skill one source names is counted in the texts of the others.
  const tags = found.map(({ vacancy }) => orElse(() => tagSkills(vocabulary, vacancy), new Set<KnownSkill>()));
  const named = found.map(({ vacancy }, i) => orElse(() => askedSkills(vocabulary, vacancy, tags[i]!), NOTHING));
  const fit = summary && fitTo(summary, states);
  const vacancies = found.map(({ mark: { mark }, vacancy }, i): RankedVacancy => ({ found_vacancy_id: vacancy.id, mark, fit: fit && fit(vacancy, named[i]!.asked) }));
  return {
    vacancies: fit ? vacancies.sort((a, b) => byFit(a.fit!, b.fit!)) : vacancies,
    market: marketMap(named.filter((_, i) => found[i]!.mark.mark !== "hidden"), states),
  };
}

const NOTHING: NamedSkills = { asked: [], others: [] };

/** One vacancy that cannot be read must not stop the ranking of all: its skills are then unknown. */
function orElse<T>(read: () => T, otherwise: T): T {
  try {
    return read();
  } catch {
    return otherwise;
  }
}

export interface RankedGroupVacancy extends RankedVacancy {
  /** What a model said; null when it has not read the vacancy. */
  assessment: Assessment | null;
  /** What has changed since then; null when nothing has, and without an assessment. */
  outdated: AssessmentChanges | null;
}

export interface GroupRanking {
  /** In the order of `rankVacancies`: assessments do not change it. `inFinalOrder` takes them into account. */
  vacancies: RankedGroupVacancy[];
  market: MarketMap;
}

/** The candidate of now. */
export interface RankingCandidate {
  summary: CandidateSummary;
  /** `candidateHash` of everything a model would be given about the candidate now. */
  sha256: string;
}

/** The found list of a group with its ranking, its market map and what a model said about its vacancies. */
export function rankGroup(store: Store, root: string, groupId: string, candidate: RankingCandidate | null): GroupRanking {
  const found = listFound(store, root, groupId);
  const { vacancies, market } = rankVacancies(found, candidate?.summary ?? null);
  const assessments = new Map(listAssessments(store, groupId).map((assessment) => [assessment.found_vacancy_id, assessment]));
  const texts = new Map(found.map(({ vacancy }) => [vacancy.id, vacancy]));
  return {
    vacancies: vacancies.map((ranked) => {
      const assessment = assessments.get(ranked.found_vacancy_id) ?? null;
      return { ...ranked, assessment, outdated: assessment && changesSince(assessment, texts.get(ranked.found_vacancy_id)!, candidate?.sha256 ?? null) };
    }),
    market,
  };
}
