// The validator: checks a tailored CV against the profile and the rule cards, and says what it needs next (ADR 43).
export { acceptCheck, acceptHumanize, prepareCheck, prepareHumanize } from "./steps.ts";
export type { HumanizedCv } from "./steps.ts";
export { coverageOf } from "./coverage.ts";
export type { Coverage, RequirementCoverage, Shown, ShownCount, VacancyCoverage } from "./coverage.ts";
export { nextRepair } from "./repairs.ts";
export type { Repair } from "./repairs.ts";
export { RULE_CHECKS } from "./rules.ts";
