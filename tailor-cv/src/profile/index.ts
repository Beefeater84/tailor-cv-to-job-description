// The candidate profile for other modules: its views for a step, its computed facts, and what the ranking of vacancies needs.
export { briefRefs, candidateBrief } from "./brief.ts";
export type { BriefProject, CandidateBrief } from "./brief.ts";
export { isBacked } from "./changes.ts";
export { computeFacts } from "./computed.ts";
export type { ComputedFacts } from "./computed.ts";
export { candidateSummary } from "./summary.ts";
export type { CandidateSummary } from "./summary.ts";
export { selectProfile, wholeProfile } from "./view.ts";
export type { LeftOut, ProfileView, SkillNotes } from "./view.ts";
