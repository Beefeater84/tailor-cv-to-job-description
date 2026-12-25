// `requirements:prepare`: merge the requirements of a group by code, or write the task for the agent.
import { prepareRequirements } from "../writer/index.ts";
import { printPrepared, printNext, printUnplacedProblems, storageCommand } from "./storage-command.ts";

export const requirementsPrepare = storageCommand({
  name: "requirements:prepare",
  usage: "<group-id> [--again]",
  summary: "merge the requirements of a group: by code when there is nothing to decide, otherwise write the task; --again always writes it",
  count: [1, 1],
  flags: ["again"],
  async run({ root, args: [id = ""], flags }) {
    if (printPrepared(await prepareRequirements(root, id, { again: flags.has("again") }))) return;
    printUnplacedProblems(root, id);
    printNext(root, id);
  },
});
