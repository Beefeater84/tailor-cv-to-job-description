// `analysis:prepare`: write the work folder in which the agent reads a vacancy.
import { prepareAnalysis } from "../writer/index.ts";
import { printPrepared, storageCommand } from "./storage-command.ts";

export const analysisPrepare = storageCommand({
  name: "analysis:prepare",
  usage: "<vacancy-id> [--again]",
  summary: "write the task of analysing a vacancy; nothing to do when its analysis is current, unless --again",
  count: [1, 1],
  flags: ["again"],
  async run({ root, args: [id = ""], flags }) {
    printPrepared(await prepareAnalysis(root, id, { again: flags.has("again") }));
  },
});
