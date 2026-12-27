// The order in which the candidate looks at the found vacancies: the estimate by code together with what a model said.
import type { FitBand } from "../contract/index.ts";
import type { RankedGroupVacancy } from "./rank.ts";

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
