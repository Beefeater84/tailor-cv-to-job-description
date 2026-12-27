// Opens `data/search.sqlite`. Every function of the storage takes the open store first; the caller closes it.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ContractError } from "../contract/index.ts";
import { StorageError } from "./error.ts";
import { MIGRATIONS, knownVersion, migrate } from "./migrations.ts";
import { DatabaseSync, isSqliteError } from "./sqlite.ts";
import type { Database } from "./sqlite.ts";
import { explainBusy, transaction } from "./transaction.ts";

const BUSY_TIMEOUT_MS = 5000;

/** The open storage of the search. */
export interface Store {
  readonly path: string;
  /** Only for the code of this folder. */
  readonly db: Database;
  close(): void;
}

/** `data/` at the root of the repository, or the folder in TAILOR_CV_DATA. */
export function defaultDataRoot(): string {
  return process.env.TAILOR_CV_DATA || fileURLToPath(new URL("../../../data/", import.meta.url));
}

/** Readers and a writer of other processes do not block each other in WAL mode. The mode stays in the file. */
function useWal(db: Database): void {
  const deadline = Date.now() + BUSY_TIMEOUT_MS;
  while (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal") {
    try {
      db.exec("PRAGMA journal_mode = WAL");
    } catch (error) {
      // SQLite does not always use the busy timeout for this change, when two processes open a new database at once.
      if (!isSqliteError(error, 5) || Date.now() > deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** Opens the database in the data root, and creates or migrates it when needed. */
export function openStore(root: string = defaultDataRoot()): Store {
  mkdirSync(root, { recursive: true });
  const path = join(root, "search.sqlite");
  const db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS, enableForeignKeyConstraints: true });
  try {
    explainBusy(() => {
      // First of all, because the change to WAL would already write to a database of a newer version.
      knownVersion(db, MIGRATIONS.length);
      useWal(db);
      migrate(db);
    });
  } catch (error) {
    db.close();
    if (isSqliteError(error, 26)) throw new StorageError("not_a_database", `${path} is not a SQLite database. It was not changed.`);
    throw error;
  }
  return { path, db, close: () => db.close() };
}

/**
 * Runs several functions of the storage as one step: all they write is kept, or nothing when `work` throws, and no other
 * process writes in between. `work` must not be async, and must not catch an error of the storage and go on.
 */
export function storeTogether<T>(store: Store, work: () => T): T {
  return transaction(store.db, "IMMEDIATE", work);
}

/** Reads the JSON of a stored record and checks it. `name` says in the error which one is broken. */
export function readRecord<T>(name: string, text: unknown, validate: (value: unknown) => T): T {
  let value: unknown;
  try {
    value = JSON.parse(String(text));
  } catch (error) {
    throw new ContractError(name, [`/: is not JSON: ${(error as Error).message}`]);
  }
  try {
    return validate(value);
  } catch (error) {
    if (error instanceof ContractError) throw new ContractError(name, error.violations);
    throw error;
  }
}

/** A time as UTC text, for a column that is sorted. */
export function sortableTime(time: string): string {
  return new Date(time).toISOString();
}
