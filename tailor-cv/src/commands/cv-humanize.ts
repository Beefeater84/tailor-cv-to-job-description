// `cv:humanize`: write the task of taking the signs of AI writing out of the CV.
import { prepareHumanize } from "../validator/index.ts";
import { printPrepared, storageCommand } from "./storage-command.ts";

export const cvHumanize = storageCommand({
  name: "cv:humanize",
  usage: "<group-id>",
  summary: "write the task of the humanizer: the texts with a style finding of the last check",
  count: [1, 1],
  async run({ root, args: [id = ""] }) {
    printPrepared(await prepareHumanize(root, id));
  },
});
