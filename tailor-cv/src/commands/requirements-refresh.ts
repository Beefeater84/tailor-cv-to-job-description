// `requirements:refresh`: count the saved merge again after a removed vacancy or a corrected analysis.
import { refreshRequirements } from "../storage/index.ts";
import { printRequirements, storageCommand } from "./storage-command.ts";

export const requirementsRefresh = storageCommand({
  name: "requirements:refresh",
  usage: "<group-id>",
  summary: "count the saved merge again after a removed vacancy or a corrected analysis",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    printRequirements(refreshRequirements(root, id));
  },
});
