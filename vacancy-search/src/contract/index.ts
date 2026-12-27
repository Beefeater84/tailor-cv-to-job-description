// The contracts of the vacancy search: types, validators and the id of a found vacancy.
export { ContractError } from "./error.ts";
export { foundVacancyId } from "./id.ts";
export * from "./types.ts";
export { siteOf } from "./site.ts";
export { toVacancyContract } from "./vacancy.ts";
export type { VacancyContract } from "./vacancy.ts";
export {
  SEARCH_SCHEMAS,
  validateAssessment,
  validateCandidate,
  validateFilters,
  validateFoundMark,
  validateFoundVacancy,
  validateGroupSearch,
  validateProposal,
  validateRun,
} from "./validate.ts";
export { titleKey, vacancyKey } from "./title.ts";
export { companyKey, fold, languageKey, words } from "./words.ts";
