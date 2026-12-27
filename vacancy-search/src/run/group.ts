// The group a search is for. The CV writer (`tailor-cv/`) makes it; here it is only read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkGroupId } from "../storage/index.ts";

export interface Group {
  id: string;
  name: string;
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
  let file: { name?: unknown; vacancy_ids?: unknown } | null;
  try {
    file = JSON.parse(text) as typeof file;
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
  const vacancyIds = file?.vacancy_ids ?? [];
  if (typeof file?.name !== "string" || !Array.isArray(vacancyIds)) throw new Error(`${path} is not a group: it needs "name" and "vacancy_ids"`);
  return { id, name: file.name, vacancyIds: vacancyIds.map(String) };
}
