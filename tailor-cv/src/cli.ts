// tailor-cv CLI. Run with tsx, e.g. `npm run cv:read -- <url-or-path>`.
import { UsageError } from "./commands/command.ts";
import type { Command } from "./commands/command.ts";
import { cvPdfAccept } from "./commands/cv-pdf-accept.ts";
import { cvPdfPrepare } from "./commands/cv-pdf-prepare.ts";
import { cvRead } from "./commands/cv-read.ts";

const COMMANDS: Command[] = [cvRead, cvPdfPrepare, cvPdfAccept];

const USAGE = `Usage:\n${COMMANDS.map(({ name, usage, summary }) => `  cli.ts ${name} ${usage}\n      ${summary}`).join("\n")}`;

async function main([name, ...args]: string[]): Promise<number> {
  if (name === undefined || name === "--help" || name === "-h") {
    console.log(USAGE);
    return name === undefined ? 2 : 0;
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (!command) {
    console.error(`Unknown command: ${name}\n${USAGE}`);
    return 2;
  }
  try {
    return await command.run(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\nUsage: cli.ts ${command.name} ${command.usage}`);
    return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
