// `group:create`: create an empty group; prints its id.
import { createGroup } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupCreate = storageCommand({
  name: "group:create",
  usage: "<name>",
  summary: "create an empty group; prints its id",
  count: [1, 1],
  run({ root, args: [name = ""] }) {
    console.log(createGroup(root, name).id);
  },
});
