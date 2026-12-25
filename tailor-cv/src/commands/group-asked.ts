// `group:asked`: record the questions about the profile the candidate was asked, also the skipped ones.
import { recordProfileQuestions } from "../storage/index.ts";
import type { AskedProfileQuestion } from "../storage/index.ts";
import { readInput, storageCommand } from "./storage-command.ts";

export const groupAsked = storageCommand({
  name: "group:asked",
  usage: "<group-id> <questions.json>",
  summary: "record the questions about the profile the candidate was asked, also the skipped ones; run it before the answers go into the profile",
  count: [2, 2],
  async run({ root, args: [id = "", path = ""] }) {
    // The storage checks the shape.
    const { profile_questions } = recordProfileQuestions(root, id, (await readInput(path)) as AskedProfileQuestion[]);
    console.log(`${profile_questions?.length ?? 0} questions about the profile recorded for ${id}`);
  },
});
