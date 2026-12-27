// Loads `node:sqlite` without its experimental warning. Only this folder uses SQLite.
import type * as Sqlite from "node:sqlite";

function load(): typeof Sqlite {
  const { emitWarning } = process;
  // Node warns once, while the module loads. The call is synchronous, so no warning of other code can come here,
  // and a different one of the module itself is passed on.
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (rest[0] === "ExperimentalWarning" && String(warning).startsWith("SQLite")) return;
    Reflect.apply(emitWarning, process, [warning, ...rest]);
  }) as typeof process.emitWarning;
  try {
    // A static import would load the module, and warn, before any code of this file runs.
    return process.getBuiltinModule("node:sqlite");
  } finally {
    process.emitWarning = emitWarning;
  }
}

export const { DatabaseSync } = load();
export type Database = Sqlite.DatabaseSync;

/** Whether SQLite failed with this primary result code: 5 busy, 26 not a database. */
export function isSqliteError(error: unknown, code: number): boolean {
  const { errcode } = error as { errcode?: unknown };
  // The low byte is the primary code, the rest says more about it.
  return error instanceof Error && typeof errcode === "number" && (errcode & 0xff) === code;
}
