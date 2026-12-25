// `cv:prepare`: write the task of writing the CV of a group, or of rewriting named places of it.
import { prepareCv } from "../writer/index.ts";
import { UsageError } from "./command.ts";
import { printPrepared, readInput, storageCommand } from "./storage-command.ts";

export const cvPrepare = storageCommand({
  name: "cv:prepare",
  usage: "<group-id> [--also <profile-unit>]... [--findings <findings.json>]",
  summary: "write the task of writing the CV; --also adds units the selection left out, --findings rewrites only the places it names",
  count: [1, 1],
  options: ["also", "findings"],
  async run({ root, args: [id = ""], options: { also, findings = [] } }) {
    const [file, ...rest] = findings;
    if (rest.length > 0) throw new UsageError("Give one file with findings");
    printPrepared(await prepareCv(root, id, { also, ...(file === undefined ? {} : { findings: await readInput(file) }) }));
  },
});
