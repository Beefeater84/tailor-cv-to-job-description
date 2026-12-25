// `group:delete`: delete a group, not its vacancies; --with-cv is needed when the group has a CV or a history.
import { deleteGroup, hasCv } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupDelete = storageCommand({
  name: "group:delete",
  usage: "<group-id> [--with-cv]",
  summary: "delete a group, not its vacancies; --with-cv is needed when the group has a CV or a history",
  count: [1, 1],
  flags: ["with-cv"],
  run({ root, args: [id = ""], flags }) {
    if (!flags.has("with-cv") && hasCv(root, id)) {
      throw new Error(`The group ${id} has a CV or a history of CVs, which would be deleted too. Use --with-cv to delete them.`);
    }
    deleteGroup(root, id);
    console.log(`Deleted the group ${id}`);
  },
});
