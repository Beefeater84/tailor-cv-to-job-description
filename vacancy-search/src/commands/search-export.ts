// `search:export`: write a found vacancy as `vacancy.json`, which the CV writer takes into a group.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { toVacancyContract } from "../contract/index.ts";
import { requireGroup } from "../run/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { requireFound } from "./search-found.ts";

export const searchExport: Command = {
  name: "search:export",
  usage: "<group-id> <found-vacancy-id> [--out <vacancy.json>]",
  summary: "write a found vacancy as vacancy.json for the CV writer; prints the path",
  count: [2, 2],
  options: ["out"],
  run({ root, store, args: [groupId = "", foundId = ""], options, host }) {
    const [out, ...more] = options.out!;
    if (out === "" || more.length > 0) throw new UsageError("--out needs one file");
    requireGroup(root, groupId);
    const text = `${JSON.stringify(toVacancyContract(requireFound(store, groupId, foundId).vacancy), null, 2)}\n`;
    // An own file in the data folder is replaced; one that the user names is not.
    const path = out === undefined ? join(root, "work", "found", foundId, "vacancy.json") : resolve(out);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { flag: out === undefined ? "w" : "wx" });
    host.out(path);
    return 0;
  },
};
