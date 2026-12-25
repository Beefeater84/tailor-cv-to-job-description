// `group:list`: list the groups.
import { listGroups } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupList = storageCommand({
  name: "group:list",
  usage: "",
  summary: "list the groups",
  count: [0, 0],
  run({ root }) {
    for (const { id, name, vacancy_ids } of listGroups(root)) console.log(`${id}  ${vacancy_ids?.length ?? 0} vacancies  ${name}`);
  },
});
