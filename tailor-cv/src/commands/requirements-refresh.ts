// `requirements:refresh`: count the saved merge again after a removed vacancy or a corrected analysis.
import { readRequirements, refreshRequirements, requirementChanges } from "../storage/index.ts";
import { printChanges, printRequirements, printUnplacedProblems, storageCommand } from "./storage-command.ts";

export const requirementsRefresh = storageCommand({
  name: "requirements:refresh",
  usage: "<group-id>",
  summary: "count the saved merge again after a removed vacancy or a corrected analysis",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    const before = readRequirements(root, id);
    const file = refreshRequirements(root, id);
    printRequirements(file);
    printChanges(requirementChanges(before, file));
    printUnplacedProblems(root, id);
  },
});
