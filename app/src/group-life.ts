// Creating and deleting a group. A group has two halves, its files and its search data, and both come and go together.
import { normalizeSpace } from "../../tailor-cv/src/contract/index.ts";
import { createGroup, deleteGroup, listGroups } from "../../tailor-cv/src/storage/index.ts";
import { openGroup } from "../../vacancy-search/src/run/index.ts";
import { removeGroup, storeTogether } from "../../vacancy-search/src/storage/index.ts";
import { groupChange, text } from "./groups.ts";
import { HttpError, sendJson } from "./http.ts";
import type { Route } from "./router.ts";
import { flag, runViews } from "./search.ts";
import type { SearchOptions } from "./search.ts";

/** An id is free again when a group is deleted, so what the search still has under it belongs to an older group. */
function create({ root, store: open, starts, readings, proposals }: SearchOptions, name: string): string {
  const store = open();
  // Inside the step, so that no group is made when the database cannot be opened or written.
  return storeTogether(store, () => {
    const { id } = createGroup(root, name);
    removeGroup(store, id);
    starts.forget(id);
    readings.forget(id);
    proposals.forget(id);
    return id;
  });
}

/** `acceptLoss`: the user knows that results which are paid for and not read are lost with the group. */
function remove({ root, store: open, starts }: SearchOptions, groupId: string, name: string, acceptLoss: boolean): void {
  const listed = listGroups(root).find(({ id }) => id === groupId);
  if (!listed) throw new HttpError(404, `Group not found: ${groupId}`);
  // A group whose file is broken is shown by its id.
  if (normalizeSpace(name) !== (listed.group?.name ?? listed.id)) throw new HttpError(409, "The name does not match. Nothing was deleted");
  const store = open();
  // One step: when the files cannot be deleted, for example while a PDF is open, the search data stays too.
  storeTogether(store, () => {
    if (listed.group) openGroup(store, root, groupId);
    const views = runViews(store, groupId);
    const isSearching = starts.isWorking(groupId) || views.some(({ status }) => status === "queued" || status === "running");
    if (isSearching) throw new HttpError(409, "A search of this group is going on. Delete the group when it has ended");
    // Without its group a run cannot be continued any more.
    if (!acceptLoss && views.some(({ can_continue, run }) => can_continue && run.max_cost_usd > 0)) {
      throw new HttpError(409, "A paid search of this group has results that you have not got yet. Nothing was deleted. Get the results first, or accept that they are lost", { unread_results: true });
    }
    removeGroup(store, groupId);
    deleteGroup(root, groupId);
  });
  starts.forget(groupId);
}

export function groupLifeRoutes(options: SearchOptions): Route[] {
  return [
    { method: "POST", path: "/api/groups", handle: (response, { body }) => sendJson(response, 200, { id: create(options, text(body.name, "name")) }) },
    groupChange("delete", (id, { name, lose_results }) => remove(options, id, text(name, "name"), flag(lose_results, "lose_results"))),
  ];
}
