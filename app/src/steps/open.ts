// The work folders of the steps that are open now, so that a page can follow them and two windows do not read the same
// vacancies. They are in one file for each step and group, such as `work/open-assessments-<group>.json`. It is changed only inside a write transaction of the search database, which
// lets one process in at a time. It is only a help: without the file every vacancy is free.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { RESULT_FILE, StepRejectedError, acceptStep } from "../../../tailor-cv/src/agent-step/index.ts";
import type { AgentStep } from "../../../tailor-cv/src/agent-step/index.ts";
import { readGroup, writeJsonTogether } from "../../../tailor-cv/src/storage/index.ts";
import { openGroup } from "../../../vacancy-search/src/run/index.ts";
import { storeTogether } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";

/** The step a folder is for; the names of the folders begin with it. */
export type StepKind = "assessment" | "proposal";

/** Reading ten texts takes minutes. After this time a batch blocks nothing any more; its answer is still taken. */
const OPEN_MS = 60 * 60_000;

interface OpenBatch {
  /** The work folder, in `work/`. */
  folder: string;
  since: string;
  /** The last sign of life: prepared, or an answer that was refused. */
  touched_at: string;
  /** Vacancies: the found ones of an assessment, the examples of a proposal. */
  ids: string[];
}

interface OpenFile {
  /** A later group with the same id has batches of its own. */
  group_created_at: string;
  batches: OpenBatch[];
}

const pathOf = (root: string, kind: StepKind, groupId: string): string => join(root, "work", `open-${kind}s-${groupId}.json`);

/** The result, or null when the file behind it is broken. */
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Also the batches that are too old. A broken file counts as none; null without a group. */
function readAll(root: string, kind: StepKind, groupId: string): OpenFile | null {
  const createdAt = orNull(() => readGroup(root, groupId))?.created_at;
  if (createdAt === undefined) return null;
  const file = orNull(() => JSON.parse(readFileSync(pathOf(root, kind, groupId), "utf8")) as Partial<OpenFile> | null);
  const batches = file?.group_created_at === createdAt && Array.isArray(file.batches) ? file.batches : [];
  return { group_created_at: createdAt, batches: batches.filter((batch) => typeof batch?.folder === "string" && Array.isArray(batch.ids)) };
}

const isOpen = (root: string, { folder, touched_at }: OpenBatch, now: Date): boolean =>
  Math.abs(now.getTime() - Date.parse(touched_at)) < OPEN_MS && existsSync(join(root, "work", basename(folder)));

function change(store: Store, root: string, kind: StepKind, groupId: string, edit: (batches: OpenBatch[]) => OpenBatch[]): void {
  storeTogether(store, () => {
    const file = readAll(root, kind, groupId);
    if (file) writeJsonTogether([{ path: pathOf(root, kind, groupId), value: { ...file, batches: edit(file.batches) } }]);
  });
}

export interface BeingRead {
  /** The work folder: its window can go on with it. */
  dir: string;
  since: string;
  ids: string[];
}

const listOpen = (root: string, kind: StepKind, groupId: string, now: Date): BeingRead[] =>
  (readAll(root, kind, groupId)?.batches ?? []).filter((batch) => isOpen(root, batch, now)).map(({ folder, since, ids }) => ({ dir: join(root, "work", basename(folder)), since, ids }));

/** Which vacancies of a group are being read now in this step, and since when; for a page. Reads two small files, and no database. */
export function openWork(root: string, kind: StepKind, groupId: string, now = new Date()): { ids: string[]; since: string | null } {
  const open = listOpen(root, kind, groupId, now);
  return { ids: [...new Set(open.flatMap(({ ids }) => ids))].sort(), since: open.map(({ since }) => since).sort()[0] ?? null };
}

/** The last sign of life of the windows that work on this step for a group; null when none is open. */
export function touchedAt(root: string, kind: StepKind, groupId: string, now: Date): string | null {
  return (readAll(root, kind, groupId)?.batches ?? []).filter((batch) => isOpen(root, batch, now)).map(({ touched_at }) => touched_at).sort().at(-1) ?? null;
}

/**
 * Makes a work folder for the vacancies that `choose` picks, and keeps them for it. `choose` gets the batches that are open
 * and must not pick theirs; no other window chooses at the same time. Null when it picks none.
 */
export function openBatch(store: Store, root: string, kind: StepKind, groupId: string, now: Date, choose: (open: BeingRead[]) => string[]): string | null {
  return storeTogether(store, () => {
    const ids = choose(listOpen(root, kind, groupId, now));
    if (ids.length === 0) return null;
    const name = `${kind}-${groupId}-${now.toISOString().replace(/\D/g, "")}`;
    let folder = name;
    for (let n = 2; existsSync(join(root, "work", folder)); n++) folder = `${name}-${n}`;
    mkdirSync(join(root, "work", folder), { recursive: true });
    const time = now.toISOString();
    change(store, root, kind, groupId, (batches) => [...batches.filter((batch) => isOpen(root, batch, now)), { folder, since: time, touched_at: time, ids }]);
    return join(root, "work", folder);
  });
}

/** The step and the group are in the name of the folder, so that a folder that cannot be read can be given back too. */
function workOf(dir: string): { kind: StepKind; groupId: string } | null {
  const [, kind, groupId] = /^(assessment|proposal)-(.+)-\d{17}(?:-\d+)?$/.exec(basename(dir)) ?? [];
  return kind && groupId ? { kind: kind as StepKind, groupId } : null;
}

/** Its window still works on it. */
function keepBatch(store: Store, root: string, dir: string, now: Date): void {
  const work = workOf(dir);
  if (work) change(store, root, work.kind, work.groupId, (batches) => batches.map((batch) => (batch.folder === basename(dir) ? { ...batch, touched_at: now.toISOString() } : batch)));
}

/** Gives the vacancies of a batch back, so that they can be read again at once. False when it was not open. */
export function dropBatch(store: Store, root: string, dir: string): boolean {
  const work = workOf(dir);
  let dropped = false;
  if (work && existsSync(pathOf(root, work.kind, work.groupId))) {
    change(store, root, work.kind, work.groupId, (batches) => {
      const left = batches.filter(({ folder }) => folder !== basename(dir));
      dropped = left.length < batches.length;
      return left;
    });
  }
  return dropped;
}

/** Gives back all batches of a group in this step. Says how many there were, also those that are too old. */
export function closeWork(store: Store, root: string, kind: StepKind, groupId: string): number {
  let closed = 0;
  if (existsSync(pathOf(root, kind, groupId))) {
    change(store, root, kind, groupId, (batches) => {
      closed = batches.length;
      return [];
    });
  }
  return closed;
}

/** The group a work folder was prepared for. */
export interface GroupMeta {
  group_id: string;
  /** The search data belongs to the group with this date, not to a later one with the same id. */
  group_created_at: string;
}

/**
 * Checks the answer in a work folder. With an answer that is refused the folder stays open for its window; one that cannot
 * be used any more is closed. Throws too when the group was deleted since. The caller closes the folder after saving.
 */
export async function acceptOpen<Meta extends GroupMeta, Output, Result extends { meta: Meta }>(step: AgentStep<Meta, Output, Result>, store: Store, root: string, dir: string, now: Date): Promise<Result> {
  let result: Result;
  try {
    result = await acceptStep(step, dir);
  } catch (error) {
    if (error instanceof StepRejectedError) keepBatch(store, root, dir, now);
    else if (existsSync(join(dir, RESULT_FILE))) dropBatch(store, root, dir);
    throw error;
  }
  const { group_id, group_created_at } = result.meta;
  if (openGroup(store, root, group_id).createdAt !== group_created_at) throw new Error(`The group "${group_id}" was deleted and made again since the step was prepared: prepare it again`);
  return result;
}
