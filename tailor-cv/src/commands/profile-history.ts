// `profile:history`: list the earlier versions of the profile, newest first.
import { listProfileHistory, profileDir } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const profileHistory = storageCommand({
  name: "profile:history",
  usage: "",
  summary: "list the earlier versions of the profile, newest first",
  count: [0, 0],
  run({ root }) {
    for (const name of listProfileHistory(profileDir(root))) console.log(name);
  },
});
