// The storage of the search: `data/search.sqlite`. No SQL and no SQLite object is needed outside this folder.
export { getAssessment, listAssessments, rankingState, saveAssessments } from "./assessments.ts";
export { StorageError } from "./error.ts";
export type { StorageErrorCode } from "./error.ts";
export { findPostingOwner, findSameName, getFoundVacancy, listCompanyVacancies, saveFoundVacancy } from "./found.ts";
export type { SavedFoundVacancy } from "./found.ts";
export { addToGroup, countAddedByRun, findByAddress, getGroupInstance, getGroupSearch, isAddedByRun, isInGroup, listGroupFound, removeGroup, removeGroupSource, saveFoundToGroup, saveGroupSource, setGroupInstance, setMark } from "./groups.ts";
export type { MarkedVacancy, SavedToGroup } from "./groups.ts";
export { getProposal, removeProposal, saveProposal } from "./proposals.ts";
export { addRun, getRun, listRuns, updateRun } from "./runs.ts";
export { checkGroupId } from "./ids.ts";
export { WORKER_SILENT_MS, getRunWork, hasWorker, keepRuns, listRunWork, releaseRun, saveRunWork, takeRun } from "./run-work.ts";
export type { RunWork } from "./run-work.ts";
export { defaultDataRoot, openStore, storeTogether } from "./store.ts";
export type { Store } from "./store.ts";
