// `match:save`: check the match of a group and save it; --after-answers when it ran again with the candidate's answers.
import { saveMatch } from "../storage/index.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const matchSave = storageCommand({
  name: "match:save",
  usage: "<group-id> <draft.json> [--after-answers]",
  summary: "check the match of a group and save it; --after-answers when it ran again with the candidate's answers",
  count: [2, 2],
  step: true,
  flags: ["after-answers"],
  async run({ root, args: [id = "", path = ""], flags, save }) {
    const { matches } = saveMatch(root, id, await readInput(path), { ...save, afterAnswers: flags.has("after-answers") });
    for (const status of ["covered", "partial", "gap"]) {
      console.log(`${status.padEnd(8)}${matches.filter((match) => match.status === status).length}`);
    }
  },
});
