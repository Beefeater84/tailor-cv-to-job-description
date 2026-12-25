// `vacancy:answer`: save the candidate's answers about a vacancy; --rest confirms the other proposals and skips the other missing values.
import { answerVacancy } from "../storage/index.ts";
import { readAnswers, storageCommand } from "./storage-command.ts";

export const vacancyAnswer = storageCommand({
  name: "vacancy:answer",
  usage: "<vacancy-id> [<answers.json>] [--rest]",
  summary: "save the candidate's answers about a vacancy; --rest confirms the other proposals and skips the other missing values",
  count: [1, 2],
  flags: ["rest"],
  async run({ root, args: [id = "", path], flags }) {
    const rest = flags.has("rest");
    const { review } = answerVacancy(root, id, await readAnswers(path, rest), { rest });
    console.log(`${review?.length ?? 0} answers saved for ${id}`);
  },
});
