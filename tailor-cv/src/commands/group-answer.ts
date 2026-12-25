// `group:answer`: save all answers of one confirmation, in the right order and all or nothing.
import { answerGroup } from "../writer/index.ts";
import { printNext, printOldNumbers, readInput, storageCommand } from "./storage-command.ts";

export const groupAnswer = storageCommand({
  name: "group:answer",
  usage: "<group-id> <answers.json>",
  summary: "save the candidate's answers of one confirmation: the group, its vacancies, the questions about the profile, then the profile",
  count: [2, 2],
  async run({ root, args: [id = "", path = ""] }) {
    const { profile, old_numbers, not_recorded } = answerGroup(root, id, await readInput(path));
    console.log(`Answers saved for ${id}`);
    if (profile.length > 0) console.log(`The profile:\n${profile.map((line) => `- ${line}`).join("\n")}`);
    printOldNumbers(old_numbers);
    if (not_recorded.length > 0) console.log(`Not recorded as asked (${not_recorded.length}), right only for questions that were not asked: ${not_recorded.join(", ")}`);
    printNext(root, id);
  },
});
