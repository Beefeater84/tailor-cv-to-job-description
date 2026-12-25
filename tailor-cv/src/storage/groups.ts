// Groups of `data/groups/`: create, rename, delete, add and remove vacancies.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { WRITER_VERSION, normalizeSpace, validateGroup } from "../contract/index.ts";
import type { VacancyGroup } from "../contract/index.ts";
import { StorageError, groupDir, isSafeId, listIds, retryLocked, slug, writeJson } from "./files.ts";
import { requireGroup, requireVacancy } from "./read.ts";

/** Options of the functions that change a group. */
export interface ChangeOptions {
  /** Defaults to the current time. */
  now?: Date;
}

function groupName(name: string): string {
  const text = normalizeSpace(name);
  if (text === "") throw new StorageError("invalid_name", "A group needs a name");
  return text;
}

function saveGroup(root: string, group: VacancyGroup, options: ChangeOptions): VacancyGroup {
  const changed = validateGroup({ ...group, updated_at: (options.now ?? new Date()).toISOString() });
  writeJson(join(groupDir(root, group.id), "group.json"), changed);
  return changed;
}

/** A group in the list. A broken `group.json` has `group: null` and says why in `error`; it can be deleted. */
export type ListedGroup = { id: string; group: VacancyGroup; error: null } | { id: string; group: null; error: string };

/** All groups, sorted by name; the broken ones last. */
export function listGroups(root: string): ListedGroup[] {
  return listIds(root, "groups")
    .map((id): ListedGroup => {
      try {
        return { id, group: requireGroup(root, id), error: null };
      } catch (error) {
        // Also a locked file: one group must not take the others from the list.
        return { id, group: null, error: error instanceof Error ? error.message : String(error) };
      }
    })
    .sort((a, b) => Number(!a.group) - Number(!b.group) || (a.group?.name ?? a.id).localeCompare(b.group?.name ?? b.id, "en"));
}

/** Creates an empty group. The id comes from the name and never changes; two groups may have the same name. */
export function createGroup(root: string, name: string, options: ChangeOptions = {}): VacancyGroup {
  const text = groupName(name);
  const base = slug(text, 60) || "group";
  mkdirSync(join(root, "groups"), { recursive: true });
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!isSafeId(id)) continue;
    try {
      // Fails when the folder exists, so two groups never share an id.
      mkdirSync(groupDir(root, id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    const created_at = (options.now ?? new Date()).toISOString();
    return saveGroup(root, { schema_version: WRITER_VERSION, id, name: text, created_at, updated_at: created_at, vacancy_ids: null }, options);
  }
}

/** Changes the name. The id stays, and nothing becomes stale. */
export function renameGroup(root: string, groupId: string, name: string, options: ChangeOptions = {}): VacancyGroup {
  return saveGroup(root, { ...requireGroup(root, groupId), name: groupName(name) }, options);
}

/** Deletes the group with its results and history. Its vacancies stay in `data/vacancies/`. */
export function deleteGroup(root: string, groupId: string): void {
  const dir = groupDir(root, groupId);
  // The file is not read, so a broken group can be deleted.
  if (!existsSync(join(dir, "group.json"))) throw new StorageError("not_found", `Group not found: ${groupId}`);
  // The rename makes it all or nothing: with an open file (a PDF viewer) it fails and the group stays whole.
  const trash = join(root, "groups", `.deleted-${groupId}-${randomBytes(4).toString("hex")}`);
  retryLocked(dir, () => renameSync(dir, trash));
  rmSync(trash, { recursive: true, force: true, maxRetries: 5 });
}

/** Adds saved vacancies to the group. One that is already there stays once. */
export function addToGroup(root: string, groupId: string, vacancyIds: string[], options: ChangeOptions = {}): VacancyGroup {
  const group = requireGroup(root, groupId);
  for (const id of vacancyIds) requireVacancy(root, id);
  const ids = [...new Set([...(group.vacancy_ids ?? []), ...vacancyIds])];
  if (ids.length === (group.vacancy_ids ?? []).length) return group;
  return saveGroup(root, { ...group, vacancy_ids: ids }, options);
}

/** Takes vacancies out of the group. They stay in `data/vacancies/`. */
export function removeFromGroup(root: string, groupId: string, vacancyIds: string[], options: ChangeOptions = {}): VacancyGroup {
  const group = requireGroup(root, groupId);
  const ids = group.vacancy_ids ?? [];
  for (const id of vacancyIds) {
    if (!ids.includes(id)) throw new StorageError("not_found", `Vacancy ${JSON.stringify(id)} is not in the group ${groupId}`);
  }
  const left = ids.filter((id) => !vacancyIds.includes(id));
  if (left.length === ids.length) return group;
  return saveGroup(root, { ...group, vacancy_ids: left.length > 0 ? left : null }, options);
}
