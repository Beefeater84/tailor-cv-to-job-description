// `analysis:save`: check the analysis of a vacancy and save it.
import { saveAnalysis } from "../storage/index.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const analysisSave = storageCommand({
  name: "analysis:save",
  usage: "<vacancy-id> <draft.json>",
  summary: "check the analysis of a vacancy and save it",
  count: [2, 2],
  step: true,
  async run({ root, args: [id = "", path = ""], save }) {
    const { requirements } = saveAnalysis(root, id, await readInput(path), save);
    console.log(`${requirements.length} requirements saved for ${id}`);
  },
});
