// `group:remove`: take vacancies out of a group; they stay saved.
import { removeFromGroup } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupRemove = storageCommand({
  name: "group:remove",
  usage: "<group-id> <vacancy-id>...",
  summary: "take vacancies out of a group; they stay saved",
  count: [2, Infinity],
  run({ root, args: [id = "", ...vacancyIds] }) {
    console.log(`${removeFromGroup(root, id, vacancyIds).vacancy_ids?.length ?? 0} vacancies in ${id}`);
  },
});
