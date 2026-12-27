// Transactions, and a clear error when another process holds the database.
import { StorageError } from "./error.ts";
import { isSqliteError } from "./sqlite.ts";
import type { Database } from "./sqlite.ts";

/** Replaces the error for a busy database with a StorageError. */
export function explainBusy<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (isSqliteError(error, 5)) {
      throw new StorageError("locked", "Another program is writing to the search database. Try again in a moment.");
    }
    throw error;
  }
}

/**
 * Runs `work` in one transaction: all of it is kept, or nothing when it throws. IMMEDIATE is for writing: it waits for
 * the other writer before the first read. DEFERRED is for several reads that must see the same state.
 * Inside another transaction the work is a part of it: an error of the work must then end the outer one too.
 */
export function transaction<T>(db: Database, mode: "IMMEDIATE" | "DEFERRED", work: () => T): T {
  if (db.isTransaction) return work();
  return explainBusy(() => {
    db.exec(`BEGIN ${mode}`);
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      // SQLite has already rolled back after some errors, for example a full disk.
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  });
}
