// `cv:prepare`: write the task of writing the CV of a group, or of rewriting named places of it.
import { prepareCv } from "../writer/index.ts";
import { UsageError } from "./command.ts";
import { printPrepared, readInput, storageCommand } from "./storage-command.ts";

export const cvPrepare = storageCommand({
  name: "cv:prepare",
  usage: "<group-id> [--also <profile-unit>]... [--findings <findings.json> | --from-report]",
  summary: "write the task of writing the CV; --also adds units the selection left out, --findings rewrites only the places it names, --from-report those the check sends back",
  count: [1, 1],
  options: ["also", "findings"],
  flags: ["from-report"],
  async run({ root, args: [id = ""], flags, options: { also, findings = [] } }) {
    const [file, ...rest] = findings;
    if (rest.length > 0) throw new UsageError("Give one file with findings");
    const fromReport = flags.has("from-report");
    if (fromReport && file !== undefined) throw new UsageError("Give --findings or --from-report, not both");
    printPrepared(await prepareCv(root, id, { also, fromReport, ...(file === undefined ? {} : { findings: await readInput(file) }) }));
  },
});
