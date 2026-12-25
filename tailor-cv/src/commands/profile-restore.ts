// `profile:restore`: bring an earlier version of the profile back; the current one goes to the history.
import { profileDir, restoreProfile } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const profileRestore = storageCommand({
  name: "profile:restore",
  usage: "<version>",
  summary: "bring an earlier version of the profile back; the current one goes to the history",
  count: [1, 1],
  run({ root, args: [version = ""] }) {
    restoreProfile(profileDir(root), version);
    console.log(`Version ${version} is the profile again`);
  },
});
