// The group a search is for. The CV writer (`tailor-cv/`) makes it; here it is only read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkGroupId, getGroupInstance, setGroupInstance, storeTogether } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";

export interface Group {
  id: string;
  name: string;
  /** Never changes: it tells the group from an earlier or a later one with the same id. */
  createdAt: string;
  vacancyIds: string[];
}

/** The group from `data/groups/<id>/group.json`. Throws when there is none, or when the file is broken. */
export function requireGroup(root: string, id: string): Group {
  checkGroupId(id);
  const path = join(root, "groups", id, "group.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new Error(`There is no group "${id}" in ${root}. Create it first: npm run group:create -- "<name>" in tailor-cv/`, { cause: error });
  }
  let file: { name?: unknown; created_at?: unknown; vacancy_ids?: unknown } | null;
  try {
    file = JSON.parse(text) as typeof file;
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
  const vacancyIds = file?.vacancy_ids ?? [];
  if (typeof file?.name !== "string" || typeof file.created_at !== "string" || !Array.isArray(vacancyIds)) throw new Error(`${path} is not a group: it needs "name", "created_at" and "vacancy_ids"`);
  return { id, name: file.name, createdAt: file.created_at, vacancyIds: vacancyIds.map(String) };
}

/**
 * The group, before its search data is read or written. Data that an earlier group left under this id is removed: the
 * group may have been deleted and made again by a program that knows nothing of the search. The runs stay without a group.
 */
export function openGroup(store: Store, root: string, id: string): Group {
  const group = requireGroup(root, id);
  if (getGroupInstance(store, id) === group.createdAt) return group;
  return storeTogether(store, () => {
    // Read again while nobody else writes: a process that has read the file of the earlier group must not remove the data of the later one.
    const now = requireGroup(root, id);
    setGroupInstance(store, id, now.createdAt);
    return now;
  });
}
