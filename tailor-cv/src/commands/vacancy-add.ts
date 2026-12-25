// `vacancy:add`: copy a vacancy of the vacancy reader into data/ and optionally put it in a group; prints its id.
import { addToGroup, addVacancy } from "../storage/index.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const vacancyAdd = storageCommand({
  name: "vacancy:add",
  usage: "<vacancy.json> [<group-id>]",
  summary: "copy a vacancy of the vacancy reader into data/ and optionally put it in a group; prints its id",
  count: [1, 2],
  async run({ root, args: [path = "", groupId] }) {
    const { id, status } = addVacancy(root, await readInput(path));
    console.error(status);
    if (groupId !== undefined) addToGroup(root, groupId, [id]);
    console.log(id);
  },
});
