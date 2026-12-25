// `profile:update`: write new facts, corrections and decisions of the candidate into the profile.
import { listProfileHistory, profileDir, updateProfile } from "../storage/index.ts";
import { describeChange } from "../profile/changes.ts";
import type { ProfileChange } from "../profile/changes.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const profileUpdate = storageCommand({
  name: "profile:update",
  usage: "<changes.json> [--check]",
  summary: "write new facts, corrections and decisions of the candidate into the profile; --check only shows what would change",
  count: [1, 1],
  flags: ["check"],
  async run({ root, args: [path = ""], flags }) {
    const check = flags.has("check");
    // The shape is checked with the changes.
    const { applied } = updateProfile(root, (await readInput(path)) as ProfileChange[], { check });
    for (const change of applied) console.log(`- ${describeChange(change)}`);
    if (!check) console.log(`The profile before is version ${listProfileHistory(profileDir(root))[0]} of the history`);
  },
});
