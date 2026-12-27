// The look-alike search of the page: opening Claude Code for a proposal of filters, and saving or discarding what it has
// proposed. Nothing here starts a search.
import { openTerminal, similarLaunch } from "../../tailor-cv/src/groups/index.ts";
import { saveProposedFilters } from "../../vacancy-search/src/run/index.ts";
import { getProposal, removeProposal, storeTogether } from "../../vacancy-search/src/storage/index.ts";
import { groupChange } from "./groups.ts";
import type { GroupOptions } from "./groups.ts";
import { HttpError, asset } from "./http.ts";
import type { Route } from "./router.ts";
import { checkGroup, savedFilters } from "./search.ts";
import type { SearchOptions } from "./search.ts";
import { MOST_EXAMPLES, readExamples } from "./similar/index.ts";

export function similarRoutes(options: SearchOptions, open: GroupOptions["open"] = openTerminal): Route[] {
  const { root, store, proposals } = options;

  /** Runs a decision about the proposal the user has seen. `isDone`: it may be gone already. */
  const decide = <T>(groupId: string, seen: unknown, isDone: boolean, run: (proposedAt: string) => T): T | undefined => {
    if (typeof seen !== "string") throw new HttpError(400, `"proposed_at" must say which proposal is meant`);
    checkGroup(options, groupId);
    const result = storeTogether(store(), () => {
      const now = getProposal(store(), groupId)?.proposed_at;
      if (now === seen) return run(seen);
      if (now === undefined && isDone) return undefined;
      throw new HttpError(409, now === undefined ? "This proposal was saved or discarded in another tab. Nothing was saved now" : "There is a newer proposal now. Nothing was changed");
    });
    // Its window has done its work. One that was started later still goes on.
    const { started } = proposals.state(groupId);
    if (started && started.since < seen) proposals.forget(groupId);
    return result;
  };

  return [
    asset("/assets/similar-view.js", "similar-view.js"),
    asset("/assets/similar-panel.js", "similar-panel.js"),
    // Claude Code reads the vacancies of the group: it uses the subscription of the user.
    groupChange("similar", async (id, { after }) => {
      checkGroup(options, id);
      const launch = similarLaunch(root, id);
      const { length } = readExamples(store(), root, id).examples;
      if (length === 0) throw new HttpError(409, "The group has no vacancy that can be read. Add one first");
      return proposals.open(id, Math.min(length, MOST_EXAMPLES), after, async () => ({ opened: await open(root, launch), command: launch.command }));
    }),
    groupChange("similar/closed", (id) => proposals.forget(id)),
    groupChange("similar/save", (id, { filters, proposed_at }) => decide(id, proposed_at, false, (seen) => savedFilters(() => saveProposedFilters(store(), root, id, filters, seen)))),
    groupChange("similar/discard", (id, { proposed_at }) => decide(id, proposed_at, true, () => void removeProposal(store(), id))),
  ];
}
