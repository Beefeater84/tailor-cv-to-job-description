// The commands of the ranking: `rank:list`, `rank:map`, `rank:prepare`, `rank:accept`, `rank:drop`.
import { join } from "node:path";
import type { FitBand } from "../../../vacancy-search/src/contract/index.ts";
import { bandOf, inFinalOrder, rankGroup } from "../../../vacancy-search/src/rank/index.ts";
import type { MarketSkill, QuickFit, RankedGroupVacancy } from "../../../vacancy-search/src/rank/index.ts";
import { getFoundVacancy } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { runCommands, tokensOf, workFolder } from "../steps/command-line.ts";
import type { Command, Output } from "../steps/command-line.ts";
import { DEFAULT_BATCH, DEFAULT_TOTAL, acceptAssessment, dropBatch, prepareAssessment, readCandidate } from "./index.ts";
import type { Wanted } from "./index.ts";

const LIST = 20;
const MAP = 30;
const MOST_LISTED = 10_000;
const MOST_TOTAL = 200;
const MOST_BATCH = 20;

const names = (skills: { name: string }[] | null): string => (skills ?? []).slice(0, 5).map(({ name }) => name).join(", ") || "none";

function estimate({ covered, missing, lowered_by, is_uncertain }: QuickFit): string {
  return [`has ${names(covered)}`, `not in the profile: ${names(missing)}`, ...(lowered_by ? [`lowered by ${lowered_by.join(", ").replaceAll("_", " ")}`] : []), ...(is_uncertain ? ["few skills recognised"] : [])].join("; ");
}

function listLines(store: Store, entry: RankedGroupVacancy): string[] {
  const { found_vacancy_id: id, mark, fit, assessment, outdated } = entry;
  const vacancy = getFoundVacancy(store, id);
  const source = assessment === null ? "estimate" : outdated === null ? "read" : `read before the ${[outdated.vacancy && "vacancy", outdated.candidate && "profile"].filter(Boolean).join(" and the ")} changed`;
  const stops = assessment?.restrictions?.filter((restriction) => restriction.stops !== "no") ?? [];
  return [
    `[${bandOf(entry) ?? "no profile"}, ${source}${mark === "new" ? "" : `, ${mark}`}] ${vacancy?.title ?? id}, ${vacancy?.company.name ?? ""}`,
    `  ${id}`,
    ...(assessment ? [`  ${assessment.reason}`] : fit ? [`  ${estimate(fit)}`] : []),
    ...(assessment?.missing ? [`  missing: ${assessment.missing.map(({ requirement }) => requirement).join("; ")}`] : []),
    ...stops.map((restriction) => `  ${restriction.stops === "yes" ? "stops" : "to ask"}: ${restriction.text}`),
  ];
}

/** How many are in each band, for example "3 good, 0 possible, 12 poor". */
const byBand = (bands: (FitBand | null)[]): string => (["good", "possible", "poor"] as const).map((band) => `${bands.filter((each) => each === band).length} ${band}`).join(", ");

const STATES: Record<NonNullable<MarketSkill["state"]>, string> = { backed: "in the profile", named: "only named in the profile", implied: "follows from another skill of the profile", not_in_profile: "not in the profile" };

function wantedArgs(groupId: string, { total, batch, poor, ids }: Wanted): string {
  return [groupId, ...(ids ?? []), `--total ${total}`, ...(batch === DEFAULT_BATCH ? [] : [`--batch ${batch}`]), ...(poor ? ["--poor"] : [])].join(" ");
}

const COMMANDS: Record<string, Command> = {
  "rank:list": {
    usage: "<group-id> [--read] [--limit <n>]",
    summary: `show the found vacancies of a group that are not hidden, the best first; ${LIST} by default. --read: all that a model has read, and no others`,
    count: [1, 1],
    options: ["limit"],
    flags: ["read"],
    run({ root, store, args: [groupId = ""], flags, number, out }) {
      const ranked = inFinalOrder(rankGroup(store, root, groupId, readCandidate(root)).vacancies).filter(({ mark }) => mark !== "hidden");
      const list = flags.has("read") ? ranked.filter(({ assessment }) => assessment) : ranked;
      const shown = list.slice(0, number("limit", flags.has("read") ? MOST_LISTED : LIST, MOST_LISTED));
      for (const entry of shown) for (const text of listLines(store, entry)) out(text);
      const read = list.filter(({ assessment, outdated }) => assessment && !outdated);
      const before = list.filter(({ outdated }) => outdated);
      const unread = ranked.filter(({ assessment }) => !assessment);
      out(`${shown.length} of ${list.length} vacancies shown`);
      out(`read: ${read.length} (${byBand(read.map(({ assessment }) => assessment!.fit))})`);
      if (before.length > 0) out(`read before something changed: ${before.length} (${byBand(before.map(({ assessment }) => assessment!.fit))})`);
      const isRanked = ranked.every(({ fit }) => fit !== null);
      out(`not read: ${unread.length}${isRanked ? ` (by the estimate: ${byBand(unread.map(({ fit }) => fit!.band))})` : ""}`);
      if (!isRanked) out("There is no candidate profile yet, so they are in the order in which they were found.");
    },
  },
  "rank:map": {
    usage: "<group-id> [--limit <n>]",
    summary: `show how many of the found vacancies ask for each skill, and whether the profile has it; ${MAP} skills by default`,
    count: [1, 1],
    options: ["limit"],
    run({ root, store, args: [groupId = ""], number, out }) {
      const { market } = rankGroup(store, root, groupId, readCandidate(root));
      for (const { name, vacancies, state } of (market.skills ?? []).slice(0, number("limit", MAP, MOST_LISTED))) out(`${String(vacancies).padStart(5)} of ${market.vacancies}  ${name}${state ? `  (${STATES[state]})` : ""}`);
      out(`${market.skills?.length ?? 0} skills in ${market.vacancies} vacancies; in ${market.without_skills} no skill was recognised`);
    },
  },
  "rank:prepare": {
    usage: "<group-id> [<found-vacancy-id>...] [--total <n>] [--batch <n>] [--poor]",
    summary: `write the task of reading the best vacancies that are not read yet or have changed; ${DEFAULT_TOTAL} in all, ${DEFAULT_BATCH} at a time. --poor: also those the estimate calls poor. With ids: only these`,
    count: [1, 1 + MOST_TOTAL],
    options: ["total", "batch"],
    flags: ["poor"],
    async run({ root, store, args: [groupId = "", ...given], number, flags, goOn, out }) {
      const ids = given.length > 0 ? [...new Set(given)] : null;
      const wanted = { total: number("total", ids?.length ?? DEFAULT_TOTAL, MOST_TOTAL), batch: number("batch", DEFAULT_BATCH, MOST_BATCH), poor: flags.has("poor"), ids };
      const { dir, vacancies, characters, poor_left_out, being_read } = await prepareAssessment(store, root, groupId, wanted);
      if (dir === null) {
        out(`next: done (${being_read.length > 0 ? "the others are being read already" : "there is nothing left to read"})`);
      } else {
        for (const { title, company } of vacancies) out(`${title}, ${company}`);
        const all = characters.candidate + characters.vacancies + characters.prompt;
        out(`${vacancies.length} vacancies, ${tokensOf(all)}; ${characters.candidate} of them are the candidate`);
        out(`Next: do the task in ${join(dir, "prompt.md")}, then run`);
        goOn("rank:accept", `"${dir}"`);
      }
      for (const batch of being_read) {
        out(`${batch.ids.length} are being read already, since ${batch.since}, in`);
        out(`  ${batch.dir}`);
        out("If that window has broken off, go on with its folder, or give its vacancies back:");
        goOn("rank:drop", `"${batch.dir}"`);
      }
      if (poor_left_out > 0) out(`${poor_left_out} more are left out because the estimate calls them poor; --poor reads them too`);
    },
  },
  "rank:accept": {
    usage: "<work-folder>",
    summary: "check result.json in a work folder and save it, or list every violation",
    count: [1, 1],
    options: [],
    async run({ root, store, args: [dir = ""], goOn, out }) {
      const { group_id, saved, skipped, rest } = await acceptAssessment(store, root, workFolder(dir));
      for (const { title, company, fit, reason, outdated } of saved) out(`[${fit}] ${title}, ${company}: ${reason}${outdated ? " (outdated already: it changed while it was read)" : ""}`);
      for (const { id, why } of skipped) out(`not saved: ${id}: ${why}`);
      if (rest) {
        out(`next: up to ${rest.total} more`);
        goOn("rank:prepare", wantedArgs(group_id, rest));
      } else out("next: done");
    },
  },
  "rank:drop": {
    usage: "<work-folder>",
    summary: "give the vacancies of a batch back that will not be read to its end, so that they can be read again at once",
    count: [1, 1],
    options: [],
    run({ root, store, args: [dir = ""], out }) {
      out(dropBatch(store, root, workFolder(dir)) ? "Its vacancies can be read again" : "This batch was not open");
    },
  },
};

export const main = (args: string[], output: Output): Promise<number> => runCommands(COMMANDS, args, output);
