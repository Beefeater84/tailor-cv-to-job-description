// The ranking of the found vacancies of a group for a page and the commands, and their reading by the connected agent.
export { readCandidate } from "./candidate.ts";
export type { CandidateBrief, GroupCandidate } from "./candidate.ts";
export { DEFAULT_BATCH, DEFAULT_TOTAL, acceptAssessment, prepareAssessment } from "./step.ts";
export type { AcceptedBatch, PreparedBatch, Wanted } from "./step.ts";
