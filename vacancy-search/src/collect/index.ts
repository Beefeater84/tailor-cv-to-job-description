// The part of collection that all job sources share: their interface, and the intake that filters and stores postings.
export { countriesIn } from "./countries.ts";
export { postingFilter, titleMatcher } from "./filters.ts";
export { openIntake } from "./intake.ts";
export type { Intake, IntakeOptions, IntakeResult, SkippedPosting } from "./intake.ts";
export { toMarkdown } from "./markdown.ts";
export type { CollectRequest, CollectedPosting, RawText, SearchRequest, SourcePage, SourcePlan, SourceUpdate, VacancySource } from "./source.ts";
