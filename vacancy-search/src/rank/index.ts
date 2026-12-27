// Ranking of found vacancies, the market map and the similarity to examples: an estimate by code, and whether what a model said is still current.
export { candidateHash, changesSince, vacancyHash } from "./current.ts";
export type { AssessmentChanges } from "./current.ts";
export { bandOfShare } from "./fit.ts";
export type { FitSkill, Lowering, QuickFit, Suits } from "./fit.ts";
export type { MarketMap, MarketSkill } from "./market.ts";
export { bandOf, inFinalOrder, inSimilarOrder, isRuledOut } from "./order.ts";
export { isBroadTitle } from "./profession.ts";
export type { TitleLikeness, TitleMatch } from "./profession.ts";
export { rankGroup, rankVacancies } from "./rank.ts";
export type { GroupRanking, RankedGroupVacancy, RankedVacancy, Ranking, RankingCandidate } from "./rank.ts";
export type { NamedIn } from "./skills.ts";
export type { ComparedExample, ExampleVacancy, LevelLikeness, Similarity, SimilarityBand } from "./similar.ts";
