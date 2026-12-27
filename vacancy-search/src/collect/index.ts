// The part of collection that all job sources share: their interface, and the intake that filters and stores postings.
export { COUNTRY_CODES } from "./country-data.ts";
export { countriesIn, placesIn } from "./countries.ts";
export { locationCountries, postingFilter, titleMatcher } from "./filters.ts";
export { openIntake } from "./intake.ts";
export type { CrowdingCompany, Intake, IntakeOptions, IntakeResult, PreparedPage, SkippedPosting } from "./intake.ts";
export { ALIKE, SURELY_ALIKE, isPartOf, likeness, openingText, textWords } from "./likeness.ts";
export type { OpeningText, TextWords } from "./likeness.ts";
export { toMarkdown } from "./markdown.ts";
export { titleSpellings, titleWordsOf } from "./spelling.ts";
export { NotStartedError } from "./source.ts";
export type { CollectRequest, CollectedPosting, RawText, SearchRequest, SourcePage, SourcePlan, SourceUpdate, VacancySource } from "./source.ts";
