// Merges what a search returned with what is stored about the same vacancy.
import type { FoundVacancy, Posting } from "../contract/index.ts";

/** The values of `newer`; where it has null, those of `older`. */
function fill<T extends object>(newer: T, older: T): T {
  return Object.fromEntries(Object.entries(newer).map(([key, value]) => [key, value ?? older[key as keyof T]])) as T;
}

export function postingKey({ source, source_id }: Posting): string {
  return JSON.stringify([source, source_id]);
}

/**
 * The record seen last wins, but its null never replaces a value. A range, a salary or a list is taken as a whole.
 * The description and the posting it came from are always of the same record. The stored postings keep their order and
 * the new ones follow.
 */
export function mergeFoundVacancies(stored: FoundVacancy, incoming: FoundVacancy): FoundVacancy {
  const incomingIsNewer = Date.parse(incoming.last_seen_at) >= Date.parse(stored.last_seen_at);
  const [newer, older] = incomingIsNewer ? [incoming, stored] : [stored, incoming];
  const postings = new Map(stored.postings.map((posting) => [postingKey(posting), posting]));
  for (const posting of incoming.postings) {
    const known = postings.get(postingKey(posting));
    const merged = !known ? posting : incomingIsNewer ? fill(posting, known) : fill(known, posting);
    postings.set(postingKey(posting), merged);
  }
  const incomingIsFirst = Date.parse(incoming.first_seen_at) < Date.parse(stored.first_seen_at);
  return {
    ...fill(newer, older),
    company: fill(newer.company, older.company),
    first_seen_at: incomingIsFirst ? incoming.first_seen_at : stored.first_seen_at,
    postings: [...postings.values()],
  };
}
