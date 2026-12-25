// `match:prepare`: write the task of comparing a group with the profile; code keeps a match whose inputs are the same.
import { prepareMatch } from "../writer/index.ts";
import { printNext, printPrepared, storageCommand } from "./storage-command.ts";

export const matchPrepare = storageCommand({
  name: "match:prepare",
  usage: "<group-id> [--again]",
  summary: "write the task of matching a group with the profile; a match whose inputs are the same is kept without a model, unless --again",
  count: [1, 1],
  flags: ["again"],
  async run({ root, args: [id = ""], flags }) {
    if (!printPrepared(await prepareMatch(root, id, { again: flags.has("again") }))) printNext(root, id);
  },
});
