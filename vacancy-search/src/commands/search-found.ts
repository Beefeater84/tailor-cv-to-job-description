// `search:found`: the found vacancies of a group with their marks, or one of them with its text.
import { requireGroup } from "../run/index.ts";
import { listGroupFound } from "../storage/index.ts";
import type { MarkedVacancy, Store } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { json, safeLine, vacancyLines } from "./print.ts";

const MARKS = ["new", "hidden", "taken"] as const;
export type Mark = (typeof MARKS)[number];

export function markOf(text: string): Mark {
  const mark = MARKS.find((known) => known === text);
  if (!mark) throw new UsageError(`There is no mark "${text}"; there are ${MARKS.join(", ")}`);
  return mark;
}

export function requireFound(store: Store, groupId: string, foundId: string): MarkedVacancy {
  const found = listGroupFound(store, groupId).find(({ vacancy }) => vacancy.id === foundId);
  if (!found) throw new Error(`The group "${groupId}" has no found vacancy "${foundId}"`);
  return found;
}

function withoutText({ mark, vacancy: { description, ...vacancy } }: MarkedVacancy): unknown {
  return { mark, vacancy: { ...vacancy, description_characters: description.length } };
}

export const searchFound: Command = {
  name: "search:found",
  usage: "<group-id> [<found-vacancy-id>] [--mark <new|hidden|taken>] [--json]",
  summary: "list the found vacancies of a group with their marks, or show one with its text",
  count: [1, 2],
  flags: ["json"],
  options: ["mark"],
  run({ root, store, args: [groupId = "", foundId], flags, options, host }) {
    const marks = options.mark!.map(markOf);
    if (marks.length > 1 || (foundId !== undefined && marks.length > 0)) throw new UsageError("--mark is given once, and only for the list");
    requireGroup(root, groupId);
    if (foundId !== undefined) {
      const found = requireFound(store, groupId, foundId);
      if (flags.has("json")) host.out(json(found));
      else for (const line of [`[${found.mark.mark}] ${vacancyLines(found.vacancy).join("\n")}`, "", ...found.vacancy.description.split("\n").map(safeLine)]) host.out(line);
      return 0;
    }
    const list = listGroupFound(store, groupId, marks[0] ?? null);
    if (flags.has("json")) host.out(json(list.map(withoutText)));
    else {
      for (const { mark, vacancy } of list) host.out(`[${mark.mark}] ${vacancyLines(vacancy).join("\n")}`);
      host.out(`${list.length} vacancies`);
    }
    return 0;
  },
};
