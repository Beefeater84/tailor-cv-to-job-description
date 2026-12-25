// `requirements:save`: check the merge of a group, count and save it.
import { saveRequirements } from "../storage/index.ts";
import { printRequirements, readInput, storageCommand } from "./storage-command.ts";

export const requirementsSave = storageCommand({
  name: "requirements:save",
  usage: "<group-id> <draft.json>",
  summary: "check the merge of a group, count and save it",
  count: [2, 2],
  step: true,
  async run({ root, args: [id = "", path = ""], save }) {
    printRequirements(saveRequirements(root, id, await readInput(path), save));
  },
});
