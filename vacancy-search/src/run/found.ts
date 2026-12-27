// The found list of a group. What is in the group is said only by its `group.json`, so a mark `taken` counts only while
// the vacancy it points to is there: a vacancy that was removed from the group is new again. And one that came into the
// group in another way, for example by its address, is taken without a mark.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FoundMark } from "../contract/index.ts";
import { checkGroupId, findByAddress, getFoundVacancy, getGroupSearch, listGroupFound } from "../storage/index.ts";
import type { MarkedVacancy, Store } from "../storage/index.ts";
import { openGroup } from "./group.ts";

/** The address of a stored vacancy; null when it cannot be read: its file is for the CV writer to complain about. */
function addressOf(root: string, vacancyId: string): string | null {
  try {
    checkGroupId(vacancyId);
    const { source_url } = JSON.parse(readFileSync(join(root, "vacancies", vacancyId, "vacancy.json"), "utf8").replace(/^\ufeff/, "")) as { source_url: string };
    return new URL(source_url).href;
  } catch {
    return null;
  }
}

/** The marks alone: much less work than the vacancies. */
export function listMarks(store: Store, root: string, groupId: string): FoundMark[] {
  const inGroup = new Set(openGroup(store, root, groupId).vacancyIds);
  const marks = getGroupSearch(store, groupId).found ?? [];
  const isCounted = (mark: FoundMark): boolean => mark.mark === "taken" && inGroup.has(mark.vacancy_id);
  const pointedTo = new Set(marks.filter(isCounted).map(({ vacancy_id }) => vacancy_id));
  const byAddress = new Map<string, string>();
  if (marks.length > 0) {
    for (const id of inGroup) {
      const url = pointedTo.has(id) ? null : addressOf(root, id);
      if (url !== null) byAddress.set(url, id);
    }
  }
  const found = byAddress.size > 0 ? findByAddress(store, groupId, [...byAddress.keys()]) : new Map<string, string>();
  return marks.map((mark): FoundMark => {
    if (isCounted(mark)) return mark;
    const { found_vacancy_id } = mark;
    const vacancy_id = byAddress.get(found.get(found_vacancy_id) ?? "");
    if (vacancy_id !== undefined) return { found_vacancy_id, mark: "taken", vacancy_id };
    return mark.mark === "taken" ? { found_vacancy_id, mark: "new", vacancy_id: null } : mark;
  });
}

/** The found vacancies with this mark, or with any; the ones first seen last come first. */
export function listFound(store: Store, root: string, groupId: string, wanted: FoundMark["mark"] | null = null): MarkedVacancy[] {
  const marks = new Map(listMarks(store, root, groupId).map((mark) => [mark.found_vacancy_id, mark]));
  return listGroupFound(store, groupId)
    .map(({ mark, vacancy }) => ({ mark: marks.get(vacancy.id) ?? mark, vacancy }))
    .filter(({ mark }) => wanted === null || mark.mark === wanted);
}

/** One found vacancy of the group, or null when its list does not have it. */
export function getFound(store: Store, root: string, groupId: string, foundId: string): MarkedVacancy | null {
  const mark = listMarks(store, root, groupId).find(({ found_vacancy_id }) => found_vacancy_id === foundId);
  const vacancy = mark ? getFoundVacancy(store, foundId) : null;
  return mark && vacancy ? { mark, vacancy } : null;
}
