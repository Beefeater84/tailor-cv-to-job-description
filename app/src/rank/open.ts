// The batches that are being read now, so that two windows do not read the same vacancies. They are in one file for each
// group, `work/open-assessments-<group>.json`. It is changed only inside a write transaction of the search database, which
// lets one process in at a time. It is only a help: without the file every vacancy is free.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { readGroup, writeJsonTogether } from "../../../tailor-cv/src/storage/index.ts";
import { storeTogether } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";

/** Reading ten texts takes minutes. After this time a batch blocks nothing any more; its answer is still taken. */
const OPEN_MS = 60 * 60_000;

interface OpenBatch {
  /** The work folder, in `work/`. */
  folder: string;
  since: string;
  /** The last sign of life: prepared, or an answer that was refused. */
  touched_at: string;
  /** Found vacancies. */
  ids: string[];
}

interface OpenFile {
  /** A later group with the same id has batches of its own. */
  group_created_at: string;
  batches: OpenBatch[];
}

const pathOf = (root: string, groupId: string): string => join(root, "work", `open-assessments-${groupId}.json`);

/** The result, or null when the file behind it is broken. */
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Also the batches that are too old. A broken file counts as none; null without a group. */
function readAll(root: string, groupId: string): OpenFile | null {
  const createdAt = orNull(() => readGroup(root, groupId))?.created_at;
  if (createdAt === undefined) return null;
  const file = orNull(() => JSON.parse(readFileSync(pathOf(root, groupId), "utf8")) as Partial<OpenFile> | null);
  const batches = file?.group_created_at === createdAt && Array.isArray(file.batches) ? file.batches : [];
  return { group_created_at: createdAt, batches: batches.filter((batch) => typeof batch?.folder === "string" && Array.isArray(batch.ids)) };
}

const isOpen = (root: string, { folder, touched_at }: OpenBatch, now: Date): boolean =>
  Math.abs(now.getTime() - Date.parse(touched_at)) < OPEN_MS && existsSync(join(root, "work", basename(folder)));

function change(store: Store, root: string, groupId: string, edit: (batches: OpenBatch[]) => OpenBatch[]): void {
  storeTogether(store, () => {
    const file = readAll(root, groupId);
    if (file) writeJsonTogether([{ path: pathOf(root, groupId), value: { ...file, batches: edit(file.batches) } }]);
  });
}

export interface BeingRead {
  /** The work folder: its window can go on with it. */
  dir: string;
  since: string;
  ids: string[];
}

const listOpen = (root: string, groupId: string, now: Date): BeingRead[] =>
  (readAll(root, groupId)?.batches ?? []).filter((batch) => isOpen(root, batch, now)).map(({ folder, since, ids }) => ({ dir: join(root, "work", basename(folder)), since, ids }));

/** Which vacancies of a group are being read now, and since when; for a page. Reads two small files, and no database. */
export function openReadings(root: string, groupId: string, now = new Date()): { ids: string[]; since: string | null } {
  const open = listOpen(root, groupId, now);
  return { ids: [...new Set(open.flatMap(({ ids }) => ids))].sort(), since: open.map(({ since }) => since).sort()[0] ?? null };
}

/**
 * Makes a work folder for the vacancies that `choose` picks, and keeps them for it. `choose` gets the batches that are open
 * and must not pick theirs; no other window chooses at the same time. Null when it picks none.
 */
export function openBatch(store: Store, root: string, groupId: string, now: Date, choose: (open: BeingRead[]) => string[]): string | null {
  return storeTogether(store, () => {
    const ids = choose(listOpen(root, groupId, now));
    if (ids.length === 0) return null;
    const name = `assessment-${groupId}-${now.toISOString().replace(/\D/g, "")}`;
    let folder = name;
    for (let n = 2; existsSync(join(root, "work", folder)); n++) folder = `${name}-${n}`;
    mkdirSync(join(root, "work", folder), { recursive: true });
    const time = now.toISOString();
    change(store, root, groupId, (batches) => [...batches.filter((batch) => isOpen(root, batch, now)), { folder, since: time, touched_at: time, ids }]);
    return join(root, "work", folder);
  });
}

/** The group is in the name of the folder, so that a folder that cannot be read can be given back too. */
const groupOf = (dir: string): string | null => /^assessment-(.+)-\d{17}(?:-\d+)?$/.exec(basename(dir))?.[1] ?? null;

/** Its window still works on it. */
export function keepBatch(store: Store, root: string, dir: string, now: Date): void {
  const groupId = groupOf(dir);
  if (groupId) change(store, root, groupId, (batches) => batches.map((batch) => (batch.folder === basename(dir) ? { ...batch, touched_at: now.toISOString() } : batch)));
}

/** Gives the vacancies of a batch back, so that they can be read again at once. False when it was not open. */
export function dropBatch(store: Store, root: string, dir: string): boolean {
  const groupId = groupOf(dir);
  let dropped = false;
  if (groupId && existsSync(pathOf(root, groupId))) {
    change(store, root, groupId, (batches) => {
      const left = batches.filter(({ folder }) => folder !== basename(dir));
      dropped = left.length < batches.length;
      return left;
    });
  }
  return dropped;
}
