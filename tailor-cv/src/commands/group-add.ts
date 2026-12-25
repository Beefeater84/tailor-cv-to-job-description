// `group:add`: add saved vacancies to a group.
import { addToGroup } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupAdd = storageCommand({
  name: "group:add",
  usage: "<group-id> <vacancy-id>...",
  summary: "add saved vacancies to a group",
  count: [2, Infinity],
  run({ root, args: [id = "", ...vacancyIds] }) {
    console.log(`${addToGroup(root, id, vacancyIds).vacancy_ids?.length ?? 0} vacancies in ${id}`);
  },
});
