// `group:questions`: print, as JSON, everything the candidate must still answer about the group and its vacancies.
import { openItems } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const groupQuestions = storageCommand({
  name: "group:questions",
  usage: "<group-id>",
  summary: "print, as JSON, everything the candidate must still answer about the group and its vacancies",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    console.log(JSON.stringify(openItems(root, id), null, 2));
  },
});
