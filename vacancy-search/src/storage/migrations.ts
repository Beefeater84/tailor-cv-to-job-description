// The tables of `search.sqlite` and the numbered steps that make them.
import { StorageError } from "./error.ts";
import type { Database } from "./sqlite.ts";
import { transaction } from "./transaction.ts";

/**
 * Step n brings the database from version n to n + 1; the version is `PRAGMA user_version`. A released step never
 * changes: a new version is a new step at the end.
 *
 * `record` holds the whole JSON of a contract. The other columns repeat only what is searched, sorted or joined; times
 * in them are UTC, so that they sort as text.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE found_vacancy (
    id TEXT PRIMARY KEY,
    first_seen_at TEXT NOT NULL,
    record TEXT NOT NULL
  ) STRICT;

  -- Which vacancy a posting belongs to; the posting itself is in the record.
  CREATE TABLE posting (
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    found_vacancy_id TEXT NOT NULL REFERENCES found_vacancy (id) ON DELETE CASCADE,
    PRIMARY KEY (source, source_id)
  ) STRICT;
  CREATE INDEX posting_vacancy ON posting (found_vacancy_id);

  CREATE TABLE run (
    id TEXT PRIMARY KEY,
    group_id TEXT,
    created_at TEXT NOT NULL,
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX run_group ON run (group_id, created_at);

  CREATE TABLE group_source (
    position INTEGER PRIMARY KEY,
    group_id TEXT NOT NULL,
    id TEXT NOT NULL,
    record TEXT NOT NULL,
    UNIQUE (group_id, id)
  ) STRICT;

  CREATE TABLE group_found (
    group_id TEXT NOT NULL,
    found_vacancy_id TEXT NOT NULL REFERENCES found_vacancy (id) ON DELETE CASCADE,
    mark TEXT NOT NULL,
    vacancy_id TEXT,
    PRIMARY KEY (group_id, found_vacancy_id)
  ) STRICT;
  CREATE INDEX group_found_vacancy ON group_found (found_vacancy_id);
  `,
  `
  -- The company and the title of the posting as \`vacancyKey\` compares them: postings of one vacancy can have different
  -- titles. A row of version 1 gets it when it is saved again.
  ALTER TABLE posting ADD COLUMN name_key TEXT NOT NULL DEFAULT '';
  CREATE INDEX posting_name ON posting (name_key);
  `,
  `
  -- The search run that added the vacancy to the group; NULL when it was not a run, or was one of version 2 or older.
  ALTER TABLE group_found ADD COLUMN added_by_run TEXT;
  `,
  `
  -- The process that carries out the run and when it last showed that it is alive; NULL when nobody does.
  ALTER TABLE run ADD COLUMN worker TEXT;
  ALTER TABLE run ADD COLUMN worker_seen_at TEXT;
  -- The time from which the source was asked for postings; NULL for all.
  ALTER TABLE run ADD COLUMN since TEXT;
  -- A JSON list of texts.
  ALTER TABLE run ADD COLUMN warnings TEXT NOT NULL DEFAULT '[]';
  `,
  `
  -- Which group the data under a group id belongs to: an id is free again when its group is deleted, and the next group
  -- with it has another \`created_at\`. Data of version 4 or older has no row, and goes to the group that has the id now.
  CREATE TABLE group_instance (
    group_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- What a model said about a found vacancy of a group. It goes when the vacancy leaves the found list.
  CREATE TABLE assessment (
    group_id TEXT NOT NULL,
    found_vacancy_id TEXT NOT NULL,
    record TEXT NOT NULL,
    PRIMARY KEY (group_id, found_vacancy_id),
    FOREIGN KEY (group_id, found_vacancy_id) REFERENCES group_found (group_id, found_vacancy_id) ON DELETE CASCADE
  ) STRICT;
  `,
  `
  -- The filters a model has proposed for a group from its vacancies, until the candidate saves or discards them.
  CREATE TABLE filter_proposal (
    group_id TEXT PRIMARY KEY,
    record TEXT NOT NULL
  ) STRICT;
  `,
];

/** The version of the database, after checking that this code knows it. */
export function knownVersion(db: Database, latest: number): number {
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (version > latest) {
    throw new StorageError(
      "newer_version",
      `The search database has version ${version}, and this program knows versions up to ${latest}. Update the program; the database was not changed.`,
    );
  }
  return version;
}

/** Throws when a row refers to one that does not exist. */
function checkReferences(db: Database): void {
  const tables = new Set(db.prepare("PRAGMA foreign_key_check").all().map(({ table }) => String(table)));
  if (tables.size > 0) throw new Error(`The migration of the search database would break references in: ${[...tables].join(", ")}`);
}

/**
 * Runs the steps the database does not have yet, all or none. Foreign keys are off meanwhile, and checked at the end:
 * a step that rebuilds a table drops the old one, which would delete the rows that refer to it.
 */
export function migrate(db: Database, steps: readonly string[] = MIGRATIONS): void {
  if (knownVersion(db, steps.length) === steps.length) return;
  // SQLite ignores this setting inside a transaction.
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    transaction(db, "IMMEDIATE", () => {
      // Read again: another process may have migrated while this one waited.
      for (const step of steps.slice(knownVersion(db, steps.length))) db.exec(step);
      checkReferences(db);
      db.exec(`PRAGMA user_version = ${steps.length}`);
    });
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}
