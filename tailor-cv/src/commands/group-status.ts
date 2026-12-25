// `group:status`: show which results of a group are missing, current or stale, and the merged requirements with counts.
import { groupStatus, readRequirements } from "../storage/index.ts";
import { printNext, printRequirements, printStep, storageCommand } from "./storage-command.ts";

export const groupStatusCommand = storageCommand({
  name: "group:status",
  usage: "<group-id>",
  summary: "show which results of a group are missing, current or stale, the merged requirements with counts, and what comes next",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    const status = groupStatus(root, id);
    for (const analysis of status.analyses) printStep("analysis", { state: analysis.state, reasons: [analysis.vacancy_id, ...analysis.reasons] });
    for (const step of ["requirements", "match", "confirmation", "cv", "report"] as const) printStep(step, status[step]);
    const requirements = readRequirements(root, id);
    if (requirements) printRequirements(requirements);
    printNext(root, id);
  },
});
