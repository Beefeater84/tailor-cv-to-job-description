// `cv:check`: check the CV of a group against the profile and the rules.
import { prepareCheck } from "../validator/index.ts";
import { printReport } from "./cv-report.ts";
import { printNext, printPrepared, storageCommand } from "./storage-command.ts";

export const cvCheck = storageCommand({
  name: "cv:check",
  usage: "<group-id>",
  summary: "check the CV of a group: code does its part, the task for the agent has only what must be judged again",
  count: [1, 1],
  async run({ root, args: [id = ""] }) {
    if (printPrepared(await prepareCheck(root, id))) return;
    printReport(root, id);
    printNext(root, id);
  },
});
