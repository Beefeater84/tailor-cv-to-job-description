// The order in which the candidate looks at the found vacancies: the estimate by code together with what a model said.
import type { FitBand } from "../contract/index.ts";
import type { RankedGroupVacancy } from "./rank.ts";
import { BAND_HEIGHT } from "./similar.ts";

const HEIGHT: Record<FitBand, number> = { poor: 0, possible: 1, good: 2 };

/** The band a vacancy counts with, see `inFinalOrder`; null without a candidate. */
export function bandOf({ fit, assessment, outdated }: RankedGroupVacancy): FitBand | null {
  if (!fit) return null;
  if (!assessment) return fit.band;
  return outdated === null || HEIGHT[assessment.fit] < HEIGHT[fit.band] ? assessment.fit : fit.band;
}

/** How much is known: read by a model, read before something changed, only estimated. */
const knowledge = ({ assessment, outdated }: RankedGroupVacancy): number => (assessment === null ? 0 : outdated === null ? 2 : 1);

/**
 * The final order. A current assessment decides the band; without one the quick fit does. An outdated assessment can only
 * lower the band of the quick fit, never raise it, so what a model judged poor stays below every unread good or possible
 * vacancy. In one band the better known comes first: current, outdated, only estimated. Among the poor ones it is the other
 * way round, because an estimate can be wrong and a reading much less so. Then the score of the quick fit decides, then the
 * given order. Without a candidate the given order stays.
 */
export function inFinalOrder(vacancies: RankedGroupVacancy[]): RankedGroupVacancy[] {
  return vacancies.toSorted((a, b) => {
    const [bandA, bandB] = [bandOf(a), bandOf(b)];
    if (bandA === null || bandB === null) return 0;
    const better = (bandA === "poor" ? -1 : 1) * (knowledge(b) - knowledge(a));
    return HEIGHT[bandB] - HEIGHT[bandA] || better || b.fit!.score - a.fit!.score;
  });
}

/**
 * Whether the vacancy is no choice whatever it is similar to: a model that has read it says poor, or, while none has, a
 * fact clearly does not suit the candidate.
 */
export function isRuledOut({ fit, assessment, outdated }: RankedGroupVacancy): boolean {
  if (assessment && outdated === null) return assessment.fit === "poor";
  return fit !== null && [fit.country, fit.language, fit.work_format].some(({ suits }) => suits === "no");
}

/**
 * The most similar to the examples first: the band of the similarity, in it the final order, and what is ruled out at the
 * end of its band. What cannot be compared stands before what has little in common. The examples themselves come last.
 * Without a candidate there is no final order, and the score of the similarity decides.
 */
export function inSimilarOrder(vacancies: RankedGroupVacancy[]): RankedGroupVacancy[] {
  const height = ({ similarity }: RankedGroupVacancy): number => (similarity ? BAND_HEIGHT[similarity.band] : -1);
  return inFinalOrder(vacancies).sort((a, b) => {
    const byBand = height(b) - height(a);
    if (byBand !== 0 || !a.similarity || !b.similarity) return byBand;
    return Number(isRuledOut(a)) - Number(isRuledOut(b)) || (a.fit && b.fit ? 0 : b.similarity.score - a.similarity.score);
  });
}
