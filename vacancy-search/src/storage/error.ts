// The error of the storage.

export type StorageErrorCode = "invalid_id" | "not_found" | "exists" | "posting_taken" | "newer_version" | "not_a_database" | "locked" | "run_taken";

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
