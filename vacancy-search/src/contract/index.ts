// The contracts of the vacancy search: types, validators and the id of a found vacancy.
export { ContractError } from "./error.ts";
export { foundVacancyId } from "./id.ts";
export * from "./types.ts";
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
