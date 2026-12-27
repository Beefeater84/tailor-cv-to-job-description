// The contracts of the vacancy search: types, validators and the id of a found vacancy.
export { ContractError } from "./error.ts";
export { foundVacancyId } from "./id.ts";
export * from "./types.ts";
export { siteOf } from "./site.ts";
export { toVacancyContract } from "./vacancy.ts";
export type { VacancyContract } from "./vacancy.ts";
export {
  SEARCH_SCHEMAS,
  validateFilters,
  validateFoundMark,
  validateFoundVacancy,
  validateGroupSearch,
  validateRun,
} from "./validate.ts";
export { companyKey, fold, languageKey, vacancyKey, words } from "./words.ts";
