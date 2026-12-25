// Contracts: the candidate profile, and the files of the writer (writer/).
export { PROFILE_VERSION, serializeProfile } from "./types.ts";
export type {
  Achievement,
  CandidateProfile,
  Certification,
  Contacts,
  Decision,
  Education,
  Hobby,
  Job,
  JobProject,
  Language,
  Month,
  Origin,
  Period,
  PeriodNote,
  Person,
  ProfileMeta,
  ProfileSource,
  Qualification,
  Role,
  Search,
  SideProject,
  Skill,
} from "./types.ts";
export { PROFILE_SCHEMA, validateProfile } from "./validate.ts";
export { ContractError, ProfileError } from "./error.ts";
export { compileSchema, consumerSchema } from "./schema.ts";
export { PROFILE_UNIT_KINDS, profileUnits } from "./units.ts";
export type { ProfileUnit, ProfileUnitKind } from "./units.ts";
export * from "./writer/index.ts";
