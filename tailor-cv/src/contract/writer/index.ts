// Contracts of the writer's files: vacancy analysis, group, merged requirements, match, confirmation, tailored CV.
export * from "./types.ts";
export { DRAFT_SCHEMAS, cvDraft, matchDraft, requirementsDraft, validateDraft } from "./draft.ts";
export type { DraftKind } from "./draft.ts";
export { checkMembers, mergeAnalyses, mergedPriority } from "./merge.ts";
export { hasQuote, hasTerm, normalizeSpace, vacancyTexts } from "./text.ts";
export {
  WRITER_SCHEMAS,
  validateAnalysis,
  validateConfirmation,
  validateCv,
  validateGroup,
  validateMatch,
  validateReport,
  validateRequirements,
  validateVacancy,
} from "./validate.ts";
export type { MatchRelated } from "./validate.ts";
