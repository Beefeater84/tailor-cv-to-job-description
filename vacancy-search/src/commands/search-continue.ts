// `search:continue`: bring an interrupted run to its end without paying again.
import { continueSearch } from "../run/index.ts";
import { contextOf } from "./command.ts";
import type { Command } from "./command.ts";
import { exitCode, json, progress, resultLines } from "./print.ts";

export const searchContinue: Command = {
  name: "search:continue",
  usage: "<run-id> [--json]",
  summary: "continue an interrupted run; the results of a paid one are read without paying again",
  count: [1, 1],
  flags: ["json"],
  async run(call) {
    const { args, flags, host } = call;
    const asJson = flags.has("json");
    const result = await continueSearch(contextOf(call, asJson ? undefined : progress(host.out)), args[0]!);
    if (asJson) host.out(json(result));
    else for (const line of ["", ...resultLines(result)]) host.out(line);
    return exitCode([result]);
  },
};
