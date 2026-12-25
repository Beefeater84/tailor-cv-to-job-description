// `match:save`: check the match of a group and save it; --after-answers when it ran again with the candidate's answers.
import type { GroupRequirements } from "../contract/index.ts";
import { matchChanges, readMatch, readRequirements, readUnlessBroken, saveMatch } from "../storage/index.ts";
import { printChanges, printMatch, readInput, storageCommand } from "./storage-command.ts";

export const matchSave = storageCommand({
  name: "match:save",
  usage: "<group-id> <draft.json> [--after-answers]",
  summary: "check the match of a group and save it; --after-answers when it ran again with the candidate's answers",
  count: [2, 2],
  step: true,
  flags: ["after-answers"],
  async run({ root, args: [id = "", path = ""], flags, save }) {
    const before = readUnlessBroken(() => readMatch(root, id));
    const match = saveMatch(root, id, await readInput(path), { ...save, afterAnswers: flags.has("after-answers") });
    printMatch(match);
    printChanges(matchChanges(before, match, readRequirements(root, id) as GroupRequirements));
  },
});
