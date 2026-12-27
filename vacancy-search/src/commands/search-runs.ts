// `search:runs`: the runs of a group, also while another process carries them out.
import { viewOf } from "../run/index.ts";
import { checkGroupId, listRunWork } from "../storage/index.ts";
import type { Command } from "./command.ts";
import { json, runLines } from "./print.ts";

export const searchRuns: Command = {
  name: "search:runs",
  usage: "[<group-id>] [--json]",
  summary: "list the runs of a group, the newest first; without a group, the runs of removed groups",
  count: [0, 1],
  flags: ["json"],
  run({ store, args: [groupId = null], flags, host }) {
    if (groupId !== null) checkGroupId(groupId);
    const now = new Date();
    const views = listRunWork(store, groupId).map((work) => viewOf(work, now));
    if (flags.has("json")) host.out(json(views));
    else if (views.length === 0) host.out("No runs");
    else for (const line of views.flatMap(runLines)) host.out(line);
    return 0;
  },
};
