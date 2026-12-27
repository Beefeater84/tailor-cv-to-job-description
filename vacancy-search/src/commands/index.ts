// The commands of the search, and the way one is chosen and its errors are told.
import { UsageError, runCommand } from "./command.ts";
import type { Command, Host } from "./command.ts";
import { plain } from "./print.ts";
import { searchContinue } from "./search-continue.ts";
import { searchCost } from "./search-cost.ts";
import { searchExport } from "./search-export.ts";
import { searchFilters } from "./search-filters.ts";
import { searchFound } from "./search-found.ts";
import { searchMark } from "./search-mark.ts";
import { searchRun } from "./search-run.ts";
import { searchRuns } from "./search-runs.ts";

export type { Host } from "./command.ts";
export { plain } from "./print.ts";

export const COMMANDS: Command[] = [searchFilters, searchCost, searchRun, searchContinue, searchRuns, searchFound, searchMark, searchExport];

const usageOf = ({ name, usage }: Command): string => `npm run ${name} -- ${usage} [--data <dir>]`;

const USAGE = `Usage:\n${COMMANDS.map((command) => `  ${usageOf(command)}\n      ${command.summary}`).join("\n")}`;

/** Runs a command and returns the exit code: 0 done, 1 an error or a source that failed, 2 wrong arguments. */
export async function main([name, ...args]: string[], host: Host): Promise<number> {
  if (name === undefined || name === "--help" || name === "-h") {
    host.out(USAGE);
    return name === undefined ? 2 : 0;
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (!command) {
    host.err(`Unknown command: ${name}\n${USAGE}`);
    return 2;
  }
  try {
    return await runCommand(command, args, host);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).split("\n").map(plain).join("\n");
    if (!(error instanceof UsageError)) {
      host.err(message);
      return 1;
    }
    host.err(`${message}\nUsage: ${usageOf(command)}`);
    return 2;
  }
}
