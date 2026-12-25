// `group:delete`: delete a group, not its vacancies; --with-cv is needed when the group has a CV.
import { deleteGroup, readCv } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupDelete = storageCommand({
  name: "group:delete",
  usage: "<group-id> [--with-cv]",
  summary: "delete a group, not its vacancies; --with-cv is needed when the group has a CV",
  count: [1, 1],
  flags: ["with-cv"],
  run({ root, args: [id = ""], flags }) {
    if (!flags.has("with-cv") && readCv(root, id)) {
      throw new Error(`The group ${id} has a CV, which would be deleted with its history. Use --with-cv to delete them too.`);
    }
    deleteGroup(root, id);
    console.log(`Deleted the group ${id}`);
  },
});
