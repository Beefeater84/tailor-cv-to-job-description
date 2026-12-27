// The storage of `data/`: vacancies, groups and the results of the writer's steps. Every function takes the data root
// first (`defaultDataRoot()`), so tests and the groups page can use their own.
export { StorageError, defaultDataRoot, isSafeId, keepFiles, readUnlessBroken, writeJsonTogether } from "./files.ts";
export type { StorageErrorCode } from "./files.ts";
export {
  readAnalysis,
  readConfirmation,
  readCv,
  readGroup,
  readMatch,
  readProfile,
  readReport,
  readRequirements,
  readVacancy,
} from "./read.ts";
export { answersIn, archiveProfile, listProfileHistory, profileDir, questionsInEffect, readProfileLog, replaceProfile, restoreProfile, updateProfile } from "./profile.ts";
export type { ProfileLog, ProfileOptions, ReplacedProfile } from "./profile.ts";
export { matchChanges, requirementChanges } from "./changes.ts";
export { currentInputs, hashOf, inputChanges, stepInputs } from "./inputs.ts";
export type { CurrentInput, Step } from "./inputs.ts";
export { addVacancy, answerVacancy, findVacancy, listVacancies, openVacancyItems, saveAnalysis } from "./vacancies.ts";
export type { AddedVacancy, AnswerOptions, OpenVacancyItem, SaveOptions, VacancyAnswer } from "./vacancies.ts";
export { addToGroup, createGroup, deleteGroup, listGroups, removeFromGroup, renameGroup } from "./groups.ts";
export type { ChangeOptions, ListedGroup } from "./groups.ts";
export { groupItems, openGroupItems } from "./confirmation.ts";
export type { OpenGroupItem } from "./confirmation.ts";
export { analysisStatus, groupStatus, hasCv, openItems } from "./status.ts";
export type { GroupStatus, OpenItems, StepStatus } from "./status.ts";
export { archiveCv, confirmGroup, listHistory, recordProfileQuestions, refreshRequirements, saveCv, saveMatch, saveRequirements, unplacedProblems } from "./steps.ts";
export type { AskedProfileQuestion, GroupAnswer, SaveCvOptions, SaveMatchOptions } from "./steps.ts";
export { cvFileHash, questionsHash, readPdfReport, saveReport } from "./report.ts";
export type { PdfReport } from "./report.ts";
