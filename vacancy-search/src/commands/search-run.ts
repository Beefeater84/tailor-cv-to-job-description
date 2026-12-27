// `search:run`: ask the sources with the filters of a group and store what they find.
import { startSearch } from "../run/index.ts";
import { UsageError, chosenSources, contextOf } from "./command.ts";
import type { Command } from "./command.ts";
import { exitCode, json, progress, resultLines } from "./print.ts";

function maxCost(given: string[]): number | null {
  if (given.length === 0) return null;
  const [text = ""] = given;
  if (given.length > 1 || !/^\d+(\.\d+)?$/.test(text) || Number(text) === 0) throw new UsageError("--max-cost needs one sum in USD, such as 1.60");
  return Number(text);
}

export const searchRun: Command = {
  name: "search:run",
  usage: "<group-id> [--source <name>]... [--max-cost <usd>] [--full] [--leave-unfinished] [--json]",
  summary: "search with the filters of a group; a paid source is asked only with --max-cost, the most it may cost",
  count: [1, 1],
  flags: ["full", "leave-unfinished", "json"],
  options: ["source", "max-cost"],
  async run(call) {
    const { args, flags, options, host } = call;
    const asJson = flags.has("json");
    const maxCostUsd = maxCost(options["max-cost"]!);
    const context = contextOf(call, asJson ? undefined : progress(host.out));
    const only = chosenSources(context.sources, options.source!);
    const results = await startSearch(context, args[0]!, { only, maxCostUsd, full: flags.has("full"), leaveUnfinished: flags.has("leave-unfinished") });
    if (asJson) host.out(json(results));
    else for (const line of ["", ...results.flatMap(resultLines)]) host.out(line);
    return exitCode(results);
  },
};
