// `group:confirm`: save the candidate's answers about the merge, the match and the gaps; --rest confirms everything else as shown.
import { confirmGroup } from "../storage/index.ts";
import { readAnswers, storageCommand } from "./storage-command.ts";

export const groupConfirm = storageCommand({
  name: "group:confirm",
  usage: "<group-id> [<answers.json>] [--rest]",
  summary: "save the candidate's answers about the merge, the match and the gaps; --rest confirms everything else as shown",
  count: [1, 2],
  flags: ["rest"],
  async run({ root, args: [id = "", path], flags }) {
    const rest = flags.has("rest");
    const { items } = confirmGroup(root, id, await readAnswers(path, rest), { rest });
    console.log(`${items?.length ?? 0} answers saved for ${id}`);
  },
});
