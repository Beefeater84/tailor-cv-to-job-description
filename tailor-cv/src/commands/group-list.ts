// `group:list`: list the groups.
import { listGroups } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupList = storageCommand({
  name: "group:list",
  usage: "",
  summary: "list the groups",
  count: [0, 0],
  run({ root }) {
    for (const { id, group, error } of listGroups(root)) {
      console.log(group ? `${id}  ${group.vacancy_ids?.length ?? 0} vacancies  ${group.name}` : `${id}  broken: ${error}`);
    }
  },
});
