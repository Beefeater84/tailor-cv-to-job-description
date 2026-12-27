// The filters a model has proposed for a group, one proposal at a time. Whether it is still current is not stored: the
// hashes of its examples are compared with the vacancies of now.
import { validateProposal } from "../contract/index.ts";
import type { FilterProposal } from "../contract/index.ts";
import { checkGroupId } from "./ids.ts";
import { readRecord } from "./store.ts";
import type { Store } from "./store.ts";
import { explainBusy } from "./transaction.ts";

/** Stores the proposal in place of the one the group had. It changes no filters. */
export function saveProposal(store: Store, groupId: string, value: unknown): FilterProposal {
  checkGroupId(groupId);
  const proposal = validateProposal(value);
  explainBusy(() =>
    store.db.prepare("INSERT INTO filter_proposal (group_id, record) VALUES (?, ?) ON CONFLICT (group_id) DO UPDATE SET record = excluded.record").run(groupId, JSON.stringify(proposal)),
  );
  return proposal;
}

/** The proposal of the group, or null when it has none. */
export function getProposal(store: Store, groupId: string): FilterProposal | null {
  const row = store.db.prepare("SELECT record FROM filter_proposal WHERE group_id = ?").get(groupId);
  return row ? readRecord(`Stored proposal of "${groupId}"`, row.record, validateProposal) : null;
}

/** False when there was none. */
export function removeProposal(store: Store, groupId: string): boolean {
  return explainBusy(() => store.db.prepare("DELETE FROM filter_proposal WHERE group_id = ?").run(groupId)).changes > 0;
}
