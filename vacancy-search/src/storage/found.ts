// Found vacancies and their postings.
import { validateFoundVacancy } from "../contract/index.ts";
import type { FoundVacancy } from "../contract/index.ts";
import { StorageError } from "./error.ts";
import { mergeFoundVacancies } from "./merge.ts";
import { readRecord, sortableTime } from "./store.ts";
import type { Store } from "./store.ts";
import { transaction } from "./transaction.ts";

export interface SavedFoundVacancy {
  /** known: a vacancy with this id was stored, and the two were merged. */
  status: "new" | "known";
  vacancy: FoundVacancy;
}

export function parseFoundVacancy(id: string, record: unknown): FoundVacancy {
  return readRecord(`Stored found vacancy "${id}"`, record, validateFoundVacancy);
}

/** The found vacancy with this id, or null. */
export function getFoundVacancy(store: Store, id: string): FoundVacancy | null {
  const row = store.db.prepare("SELECT record FROM found_vacancy WHERE id = ?").get(id);
  return row ? parseFoundVacancy(id, row.record) : null;
}

/** The id of the found vacancy a posting belongs to, or null when the posting is not stored. */
export function findPostingOwner(store: Store, source: string, sourceId: string): string | null {
  const row = store.db.prepare("SELECT found_vacancy_id FROM posting WHERE source = ? AND source_id = ?").get(source, sourceId);
  return row ? String(row.found_vacancy_id) : null;
}

/**
 * Stores a found vacancy, or merges it into the stored one with its id. When one of its postings belongs to another
 * found vacancy (the source changed the title, for example), nothing is stored and the error has the code
 * `posting_taken`: whether the two are one vacancy is for the caller to decide. `findPostingOwner` tells it before.
 */
export function saveFoundVacancy(store: Store, value: unknown): SavedFoundVacancy {
  const incoming = validateFoundVacancy(value);
  return transaction(store.db, "IMMEDIATE", () => writeFoundVacancy(store, incoming));
}

/** `saveFoundVacancy` for a checked record, inside a transaction of the caller. */
export function writeFoundVacancy(store: Store, incoming: FoundVacancy): SavedFoundVacancy {
  const { db } = store;
  const { id } = incoming;
  const taken = incoming.postings.flatMap(({ source, source_id }) => {
    const owner = findPostingOwner(store, source, source_id);
    return owner !== null && owner !== id ? [`${source} ${source_id} belongs to "${owner}"`] : [];
  });
  if (taken.length > 0) {
    throw new StorageError("posting_taken", `"${id}" was not saved, its postings are of another found vacancy: ${taken.join("; ")}`);
  }
  const stored = getFoundVacancy(store, id);
  const vacancy = stored ? validateFoundVacancy(mergeFoundVacancies(stored, incoming)) : incoming;
  db.prepare(
    `INSERT INTO found_vacancy (id, first_seen_at, record) VALUES (?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET first_seen_at = excluded.first_seen_at, record = excluded.record`,
  ).run(id, sortableTime(vacancy.first_seen_at), JSON.stringify(vacancy));
  const addPosting = db.prepare("INSERT INTO posting (source, source_id, found_vacancy_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
  for (const { source, source_id } of incoming.postings) addPosting.run(source, source_id, id);
  return { status: stored ? "known" : "new", vacancy };
}
