// The storage of the search: `data/search.sqlite`. No SQL and no SQLite object is needed outside this folder.
export { StorageError } from "./error.ts";
export type { StorageErrorCode } from "./error.ts";
export { findPostingOwner, getFoundVacancy, saveFoundVacancy } from "./found.ts";
export type { SavedFoundVacancy } from "./found.ts";
export { addToGroup, getGroupSearch, listGroupFound, removeGroup, removeGroupSource, saveFoundToGroup, saveGroupSource, setMark } from "./groups.ts";
export type { MarkedVacancy, SavedToGroup } from "./groups.ts";
export { addRun, getRun, listRuns, updateRun } from "./runs.ts";
export { defaultDataRoot, openStore } from "./store.ts";
export type { Store } from "./store.ts";
