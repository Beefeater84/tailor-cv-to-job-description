// `group:overview`: everything the candidate confirms before the writing, and a file for the answers.
import { join } from "node:path";
import { writeJsonTogether } from "../storage/index.ts";
import { answersTemplate, groupOverview } from "../writer/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupOverviewCommand = storageCommand({
  name: "group:overview",
  usage: "<group-id>",
  summary: "print everything the candidate confirms before the writing, and write a file for the answers",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    console.log(groupOverview(root, id));
    const path = join(root, "work", `answers-${id}-${new Date().toISOString().replace(/\D/g, "")}.json`);
    writeJsonTogether([{ path, value: answersTemplate(root, id) }]);
    console.log(`Put the answers into ${path}, then run\n  npm run group:answer -- ${id} "${path}"`);
  },
});
