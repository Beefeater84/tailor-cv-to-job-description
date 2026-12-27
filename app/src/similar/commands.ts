// The commands of the look-alike search: `similar:prepare`, `similar:accept`, `similar:drop`, `similar:list`.
import { join } from "node:path";
import { bandOf } from "../../../vacancy-search/src/rank/index.ts";
import type { ComparedExample, RankedGroupVacancy, Similarity, SimilarityBand } from "../../../vacancy-search/src/rank/index.ts";
import { getFoundVacancy } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { runCommands, tokensOf, workFolder } from "../steps/command-line.ts";
import type { Command, Output } from "../steps/command-line.ts";
import { dropBatch } from "../steps/open.ts";
import { MOST_EXAMPLES, acceptProposal, prepareProposal, similarGroup } from "./index.ts";

const LIST = 20;
const MOST_LISTED = 10_000;

const BANDS: Record<SimilarityBand, string> = { very_similar: "very similar", similar: "similar", little: "little in common", unknown: "too little text to compare" };

function facts({ title, seniority, work_format }: Similarity): string {
  const titles = { same: "same kind of title", same_field: "same field", close: "a neighbouring field", other: "another profession", unknown: null }[title];
  const levels = { same: "same level", near: null, different: "another level", unknown: null }[seniority];
  const formats = { same: "same work format", different: "another work format", unknown: null }[work_format];
  return [titles, levels, formats].filter(Boolean).join(", ");
}

const nameOf = ({ id, title, company }: Pick<ComparedExample, "id" | "title" | "company">): string => [title, company].filter(Boolean).join(", ") || id;

function listLines(store: Store, entry: RankedGroupVacancy, examples: ComparedExample[]): string[] {
  const { found_vacancy_id: id, mark, similarity } = entry;
  const vacancy = getFoundVacancy(store, id);
  const { band, example, shared_skills } = similarity!;
  const closest = examples.find((each) => each.id === example)!;
  const about = facts(similarity!);
  return [
    `[${BANDS[band]}] ${vacancy?.title ?? id}, ${vacancy?.company.name ?? ""}`,
    `  ${id}${mark === "new" ? "" : ` (${mark})`}`,
    `  ${band === "little" || band === "unknown" ? "closest to" : "like"} ${nameOf(closest)}: shares ${shared_skills?.join(", ") ?? "no known skills"}${about ? `; ${about}` : ""}`,
    `  fit: ${bandOf(entry) ?? "no profile"} (${entry.assessment ? (entry.outdated ? "read before something changed" : "read") : "estimate"})`,
  ];
}

const COMMANDS: Record<string, Command> = {
  "similar:list": {
    usage: "<group-id> [--limit <n>]",
    summary: `show the found vacancies of a group that are not hidden, the most similar to the vacancies of the group first; ${LIST} by default`,
    count: [1, 1],
    options: ["limit"],
    run({ root, store, args: [groupId = ""], number, out }) {
      const { vacancies, examples, unreadable } = similarGroup(store, root, groupId);
      if (examples.length === 0) throw new Error(`The group "${groupId}" has no vacancy that can be read, so nothing can be compared with it. Add one first`);
      const list = vacancies.filter(({ mark, similarity }) => mark !== "hidden" && similarity);
      const shown = list.slice(0, number("limit", LIST, MOST_LISTED));
      for (const entry of shown) for (const text of listLines(store, entry, examples)) out(text);
      const count = (band: SimilarityBand): number => list.filter(({ similarity }) => similarity!.band === band).length;
      out(`${shown.length} of ${list.length} vacancies shown: ${(["very_similar", "similar", "unknown", "little"] as const).map((band) => `${count(band)} ${BANDS[band]}`).join(", ")}`);
      for (const example of examples) {
        if (!example.is_comparable) out(`${nameOf(example)}: few skills are recognised in it, so hardly anything is compared with it`);
        else if (example.closest?.band === "little") out(`${nameOf(example)} has little in common with the other vacancies of the group`);
      }
      if (unreadable.length > 0) out(`not compared, because their files cannot be read: ${unreadable.join(", ")}`);
    },
  },
  "similar:prepare": {
    usage: "<group-id>",
    summary: `write the task of proposing filters from the vacancies of a group, at most the newest ${MOST_EXAMPLES}`,
    count: [1, 1],
    options: [],
    async run({ root, store, args: [groupId = ""], goOn, out }) {
      const { dir, examples, older_left_out, unreadable, characters } = await prepareProposal(store, root, groupId);
      for (const example of examples) out(nameOf(example));
      if (older_left_out > 0) out(`${older_left_out} older ones are left out: only the newest ${MOST_EXAMPLES} are read`);
      if (unreadable.length > 0) out(`left out, because their files cannot be read: ${unreadable.join(", ")}`);
      out(`${examples.length} examples, ${tokensOf(characters)}`);
      out(`Next: do the task in ${join(dir, "prompt.md")}, then run`);
      goOn("similar:accept", `"${dir}"`);
    },
  },
  "similar:accept": {
    usage: "<work-folder>",
    summary: "check result.json in a work folder and store it as the proposal of the group, or list every violation. It saves no filters and starts no search",
    count: [1, 1],
    options: [],
    async run({ root, store, args: [dir = ""], out }) {
      const { proposal, is_outdated, is_saved } = await acceptProposal(store, root, workFolder(dir));
      out(proposal.summary);
      const { filters, reasons } = proposal;
      for (const name of Object.keys(filters) as (keyof typeof filters)[]) {
        const value = filters[name];
        const text = value === null ? "left open" : Array.isArray(value) ? value.map((each) => `"${each}"`).join(", ") : `${value.min ?? "any"} to ${value.max ?? "any"}`;
        out(`${name}: ${text}${reasons[name] ? `. ${reasons[name]}` : ""}`);
      }
      for (const { vacancy_id, reason } of proposal.titles_not_met ?? []) out(`not found by the titles: ${vacancy_id}. ${reason}`);
      if (!is_saved) out("not stored: the vacancies of the group have changed since, and a newer proposal is there");
      else out(`The proposal is on the page of the group. No filters are saved and no search is started${is_outdated ? ". It is outdated already: the vacancies of the group changed while it was made" : ""}`);
    },
  },
  "similar:drop": {
    usage: "<work-folder>",
    summary: "close a work folder whose task will not be done to its end, so that the page does not wait for it",
    count: [1, 1],
    options: [],
    run({ root, store, args: [dir = ""], out }) {
      out(dropBatch(store, root, workFolder(dir)) ? "It is closed. No proposal was stored from it" : "This work folder was not open");
    },
  },
};

export const main = (args: string[], output: Output): Promise<number> => runCommands(COMMANDS, args, output);
