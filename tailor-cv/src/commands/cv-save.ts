// `cv:save`: check the tailored CV of a group and save it; the previous one goes to history/, except with --revision (an edit of the current CV).
import { saveCv } from "../storage/index.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const cvSave = storageCommand({
  name: "cv:save",
  usage: "<group-id> <draft.json> [--revision]",
  summary: "check the tailored CV of a group and save it; the previous one goes to history/, except with --revision (an edit of the current CV)",
  count: [2, 2],
  step: true,
  flags: ["revision"],
  async run({ root, args: [id = "", path = ""], flags, save }) {
    saveCv(root, id, await readInput(path), { ...save, revision: flags.has("revision") });
    console.log(`CV saved for ${id}`);
  },
});
