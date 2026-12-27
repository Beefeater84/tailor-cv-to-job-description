// `search:filters`: save or show the filters of a group.
import { readFileSync } from "node:fs";
import { getFilters, saveFilters } from "../run/index.ts";
import type { Command } from "./command.ts";
import { filterLines, json } from "./print.ts";

function readJson(path: string): unknown {
  const text = readFileSync(path, "utf8");
  try {
    // PowerShell 5.1 writes a byte order mark.
    return JSON.parse(text.replace(/^\ufeff/, ""));
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
}

export const searchFilters: Command = {
  name: "search:filters",
  usage: "<group-id> [<filters.json>] [--json]",
  summary: "save the filters of a group from a file, or show the saved ones",
  count: [1, 2],
  flags: ["json"],
  run({ root, store, args: [groupId = "", path], flags, host }) {
    const filters = path === undefined ? getFilters(store, root, groupId) : saveFilters(store, root, groupId, readJson(path));
    if (flags.has("json")) host.out(json(filters));
    else if (!filters) host.out(`The group ${groupId} has no filters yet`);
    else for (const line of filterLines(filters)) host.out(line);
    return 0;
  },
};
