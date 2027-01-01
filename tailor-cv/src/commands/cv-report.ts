// `cv:report`: show the last check of the CV of a group.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ReportPlace } from "../contract/index.ts";
import { groupDir } from "../storage/files.ts";
import { StorageError, groupStatus, readPdfReport, readReport } from "../storage/index.ts";
import { printStep, storageCommand } from "./storage-command.ts";

function line(rule: string, { place, quote, reason, result }: ReportPlace): string {
  return `- ${rule} ${place}: ${result}${quote ? ` "${quote}"` : ""}${reason ? `. ${reason}` : ""}`;
}

/** The report in the order a person needs it: what is not true, what fails, what to ask, then the rest in numbers. */
export function printReport(root: string, groupId: string): void {
  const report = readReport(root, groupId);
  if (!report) throw new StorageError("not_found", `The CV of ${groupId} has not been checked yet: run cv:check`);
  const { verdict, preliminary, scores, unbacked, rules, warnings, page_excess: excess, reverted, rounds } = report;
  const shown = (score: number | null): string => (score === null ? "no score" : String(score));
  console.log(`verdict: ${verdict}${preliminary ? " (preliminary: some checks need the PDF)" : ""}`);
  console.log(`score: CV rules ${shown(scores.cv)}, style ${shown(scores.style)} (from 0 to 100, to compare versions of this CV only)`);
  console.log(`repairs: writer ${rounds.writer}, humanizer ${rounds.humanizer}, after the PDF ${rounds.after_pdf}`);
  if (existsSync(join(groupDir(root, groupId), "CV.pdf")) && readPdfReport(root, groupId) === null) {
    console.log("CV.pdf in the folder of the group is not a print of this CV: do not send it.");
  }
  const print = (title: string, lines: string[]): void => {
    if (lines.length > 0) console.log(`${title}:\n${lines.join("\n")}`);
  };
  print("Not backed by the profile", (unbacked ?? []).map(({ place, quote, reason }) => `- ${place}${quote ? ` "${quote}"` : ""}: ${reason}`));
  // The heaviest rules first; the umbrella GEN-05 only repeats the others until there is a PDF.
  const places = [...rules].sort((a, b) => b.weight - a.weight).flatMap(({ rule, places: own }) => (own ?? []).map((place) => ({ rule, place })));
  const having = (...results: string[]): string[] => places.filter(({ place }) => results.includes(place.result)).map(({ rule, place }) => line(rule, place));
  print("Fails", having("fail"));
  print("Only in part", having("partial"));
  if (excess) console.log(`Too long: ${excess.lines} lines (${excess.height_mm} mm) after the last allowed page.`);
  print("Questions for the candidate", having("not_asked"));
  print("Missing facts the candidate was asked for", having("missing_fact"));
  print("Overridden by the candidate", having("overridden"));
  print("Warnings", (warnings ?? []).map((warning) => `- ${warning}`));
  print("Edits of the humanizer taken back", (reverted ?? []).map(({ place, text, reason }) => `- ${place} "${text}": ${reason}`));
  const count = (result: string): number => rules.filter((rule) => rule.result === result).length;
  console.log(`rules: ${["pass", "partial", "fail", "missing_fact", "not_asked", "overridden", "pending", "not_applicable"].map((result) => `${result} ${count(result)}`).join(", ")}`);
}

export const cvReport = storageCommand({
  name: "cv:report",
  usage: "<group-id>",
  summary: "show the last check of the CV: the verdict, the scores, what fails and what to ask the candidate",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    printStep("report", groupStatus(root, id).report);
    printReport(root, id);
  },
});
