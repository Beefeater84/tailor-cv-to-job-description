// `step:accept`: check what the agent gave in a work folder of the writer and save it.
import { isAbsolute } from "node:path";
import { acceptAnalysis, acceptCv, acceptCvRevision, acceptMatch, acceptRequirements, writerStepOf } from "../writer/index.ts";
import { acceptCheck, acceptHumanize } from "../validator/index.ts";
import { printReport } from "./cv-report.ts";
import { UsageError } from "./command.ts";
import { printChanges, printMatch, printNext, printRequirements, printUnplacedProblems, storageCommand } from "./storage-command.ts";

export const stepAccept = storageCommand({
  name: "step:accept",
  usage: "<work-folder>",
  summary: "check the agent's result.json in a work folder of the writer and save it, or list every violation",
  count: [1, 1],
  async run({ root, args: [dir = ""] }) {
    if (!isAbsolute(dir)) throw new UsageError(`Give the absolute path of the work folder, not "${dir}"`);
    const step = await writerStepOf(dir);
    if (step === "analysis") {
      const { vacancy_id, requirements } = await acceptAnalysis(root, dir);
      console.log(`${requirements.length} requirements saved for ${vacancy_id}`);
    } else if (step === "requirements") {
      const { file, changes } = await acceptRequirements(root, dir);
      printRequirements(file);
      printChanges(changes);
      printUnplacedProblems(root, file.group_id);
      printNext(root, file.group_id);
    } else if (step === "match") {
      const { file, changes, rerun } = await acceptMatch(root, dir);
      printMatch(file);
      printChanges(changes);
      if (rerun) console.log("The confirmation covers this match: it ran with the candidate's answers.");
      printNext(root, file.group_id);
    } else if (step === "cv") {
      const { group_id } = await acceptCv(root, dir);
      console.log(`CV saved for ${group_id}`);
      printNext(root, group_id);
    } else if (step === "cv-check") {
      const { group_id } = await acceptCheck(root, dir);
      printReport(root, group_id);
      printNext(root, group_id);
    } else if (step === "cv-humanize") {
      const { groupId, edited, refused, flagged } = await acceptHumanize(root, dir);
      console.log(`${edited.length} texts edited for ${groupId}`);
      for (const { place, reason } of refused) console.log(`refused: ${place}: ${reason}`);
      for (const { place, reason } of flagged) console.log(`to ask the candidate: ${place}: ${reason}`);
      printNext(root, groupId);
    } else {
      const { cv, unchanged } = await acceptCvRevision(root, dir);
      console.log(`CV revised for ${cv.group_id}`);
      for (const { place, reason } of unchanged) console.log(`not changed: ${place}: ${reason}`);
      printNext(root, cv.group_id);
    }
  },
});
