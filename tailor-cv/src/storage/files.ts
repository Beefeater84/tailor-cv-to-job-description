// Files of `data/`: safe ids, paths, atomic writes. The calls are synchronous on purpose: one read-change-write
// can then not be interleaved with another request of the same process (the groups page).
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ContractError, ProfileError } from "../contract/index.ts";

export type StorageErrorCode = "invalid_id" | "invalid_name" | "invalid_url" | "not_found" | "not_ready" | "locked";

/** The storage cannot do what was asked. `code` says why, for the exit code or the HTTP status. */
export class StorageError extends Error {
  override name = "StorageError";

  constructor(
    readonly code: StorageErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** `data/` at the root of the repository, or the folder in TAILOR_CV_DATA. */
export function defaultDataRoot(): string {
  return process.env.TAILOR_CV_DATA || fileURLToPath(new URL("../../../data/", import.meta.url));
}

const MAX_ID = 80;
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Windows opens a device, not a folder, for these names.
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/** Whether an id is one safe folder name: no separators, no dots, no reserved Windows name. */
export function isSafeId(id: string): boolean {
  return id.length <= MAX_ID && ID_PATTERN.test(id) && !RESERVED.test(id);
}

/** Lowercase Latin letters, digits and single hyphens; "" when nothing of the text is left. */
export function slug(text: string, maxLength: number): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, maxLength)
    .replace(/-$/, "");
}

function itemDir(root: string, kind: "vacancies" | "groups", id: string): string {
  if (typeof id !== "string" || !isSafeId(id)) throw new StorageError("invalid_id", `Not a valid id: ${JSON.stringify(id)}`);
  return join(root, kind, id);
}

export function vacancyDir(root: string, id: string): string {
  return itemDir(root, "vacancies", id);
}

export function groupDir(root: string, id: string): string {
  return itemDir(root, "groups", id);
}

export function profilePath(root: string): string {
  return join(root, "profile", "profile.json");
}

/** Ids of the vacancies or groups that have their main file, sorted. */
export function listIds(root: string, kind: "vacancies" | "groups"): string[] {
  const dir = join(root, kind);
  const mainFile = kind === "vacancies" ? "vacancy.json" : "group.json";
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isSafeId(name) && existsSync(join(dir, name, mainFile)))
    .sort();
}

function isLock(error: unknown): boolean {
  return ["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "");
}

/** Runs a file operation again for a short time while another program (antivirus, a PDF viewer) holds the file. */
export function retryLocked(path: string, run: () => void): void {
  for (let attempt = 0; ; attempt++) {
    try {
      run();
      return;
    } catch (error) {
      if (!isLock(error)) throw error;
      if (attempt === 5) throw new StorageError("locked", `Another program uses ${path}. Close it and try again.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * 2 ** attempt);
    }
  }
}

/** Writes JSON so that a reader sees the old file or the new one, never a part: a temporary file, then a rename. */
export function writeJson(path: string, value: unknown): void {
  writeJsonTogether([{ path, value }]);
}

/**
 * Writes several files like `writeJson`. None is replaced before all are written beside their places; then they are
 * renamed in the given order. `beforeRename` may throw to stop at the last moment.
 */
export function writeJsonTogether(files: { path: string; value: unknown }[], beforeRename?: () => void): void {
  const parts = files.map(({ path, value }) => ({ path, value, temporary: `${path}.${randomBytes(4).toString("hex")}.tmp` }));
  try {
    for (const { path, value, temporary } of parts) {
      mkdirSync(dirname(path), { recursive: true });
      const file = openSync(temporary, "wx");
      try {
        writeSync(file, `${JSON.stringify(value, null, 2)}\n`);
        fsyncSync(file);
      } finally {
        closeSync(file);
      }
    }
    beforeRename?.();
    for (const { path, temporary } of parts) retryLocked(path, () => renameSync(temporary, path));
  } finally {
    for (const { temporary } of parts) rmSync(temporary, { force: true });
  }
}

/** Remembers files as they are; the returned function puts back those that have changed since. */
export function keepFiles(paths: string[]): () => void {
  const read = (path: string): Buffer | null => (existsSync(path) ? readFileSync(path) : null);
  const before = paths.map((path) => ({ path, content: read(path) }));
  return () => {
    for (const { path, content } of before) {
      const now = read(path);
      if (content === null ? now === null : now?.equals(content)) continue;
      retryLocked(path, () => (content === null ? rmSync(path, { force: true }) : writeFileSync(path, content)));
    }
  };
}

/** Reads and validates a file; null when it does not exist. */
export function readJson<T>(path: string, validate: (value: unknown) => T): T | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  let value: unknown;
  try {
    // PowerShell 5.1 writes a byte order mark.
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new ContractError(path, [`/: is not JSON: ${(error as Error).message}`]);
  }
  try {
    return validate(value);
  } catch (error) {
    if (error instanceof ContractError) throw new ContractError(`${error.contract} in ${path}`, error.violations);
    throw error;
  }
}

/** Whether the error says that a stored file is not what its contract asks for. */
export function isBroken(error: unknown): error is ContractError | ProfileError {
  return error instanceof ContractError || error instanceof ProfileError;
}

/** The result of a read, or null when the file is broken: for the functions that replace it. */
export function readUnlessBroken<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (isBroken(error)) return null;
    throw error;
  }
}

/** Writes JSON over a file that may be broken; a broken one is kept beside it as `<name>.broken-<time>`. */
export function replaceJson(path: string, value: unknown, broken: boolean): void {
  if (broken && existsSync(path)) {
    const time = new Date().toISOString().replace(/[:.]/g, "-");
    retryLocked(path, () => renameSync(path, `${path}.broken-${time}`));
  }
  writeJson(path, value);
}
