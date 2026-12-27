// The found list of a group. What is in the group is said only by its `group.json`, so a mark `taken` counts only while
// the vacancy it points to is there: a vacancy that was removed from the group is new again.
import type { FoundMark } from "../contract/index.ts";
import { getFoundVacancy, getGroupSearch, listGroupFound } from "../storage/index.ts";
import type { MarkedVacancy, Store } from "../storage/index.ts";
import { requireGroup } from "./group.ts";

function markIn(vacancyIds: string[]): (mark: FoundMark) => FoundMark {
  const inGroup = new Set(vacancyIds);
  return (mark) => (mark.mark === "taken" && !inGroup.has(mark.vacancy_id) ? { found_vacancy_id: mark.found_vacancy_id, mark: "new", vacancy_id: null } : mark);
}

/** The marks alone: much less work than the vacancies. */
export function listMarks(store: Store, root: string, groupId: string): FoundMark[] {
  return (getGroupSearch(store, groupId).found ?? []).map(markIn(requireGroup(root, groupId).vacancyIds));
}

/** The found vacancies with this mark, or with any; the ones first seen last come first. */
export function listFound(store: Store, root: string, groupId: string, wanted: FoundMark["mark"] | null = null): MarkedVacancy[] {
  const effective = markIn(requireGroup(root, groupId).vacancyIds);
  return listGroupFound(store, groupId)
    .map(({ mark, vacancy }) => ({ mark: effective(mark), vacancy }))
    .filter(({ mark }) => wanted === null || mark.mark === wanted);
}

/** One found vacancy of the group, or null when its list does not have it. */
export function getFound(store: Store, root: string, groupId: string, foundId: string): MarkedVacancy | null {
  const mark = listMarks(store, root, groupId).find(({ found_vacancy_id }) => found_vacancy_id === foundId);
  const vacancy = mark ? getFoundVacancy(store, foundId) : null;
  return mark && vacancy ? { mark, vacancy } : null;
}
