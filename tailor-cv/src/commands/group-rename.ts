// `group:rename`: rename a group; its id stays.
import { renameGroup } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupRename = storageCommand({
  name: "group:rename",
  usage: "<group-id> <name>",
  summary: "rename a group; its id stays",
  count: [2, 2],
  run({ root, args: [id = "", name = ""] }) {
    console.log(renameGroup(root, id, name).name);
  },
});
