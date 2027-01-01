// `cv:report`: show the last check of the CV of a group.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ReportPlace } from "../contract/index.ts";
import { groupDir } from "../storage/files.ts";
import { StorageError, groupStatus, readAnalysis, readCv, readGroup, readMatch, readPdfReport, readReport, readRequirements } from "../storage/index.ts";
import { coverageOf } from "../validator/index.ts";
import type { RequirementCoverage, ShownCount } from "../validator/index.ts";
import { printStep, storageCommand } from "./storage-command.ts";

function line(rule: string, { place, quote, reason, result }: ReportPlace): string {
  return `- ${rule} ${place}: ${result}${quote ? ` "${quote}"` : ""}${reason ? `. ${reason}` : ""}`;
}

const counted = ({ shown, partial, total }: ShownCount): string => (total === 0 ? "none asked" : `${shown} of ${total}${partial > 0 ? ` and ${partial} in part` : ""}`);

const missed = ({ requirement: { text, must_have_count: must, vacancy_count: count }, shown, missing }: RequirementCoverage, vacancies: number): string => {
  const why = { shown: "", partial: "the profile has it only in part", hidden: `the profile has it${missing ? " in part" : ""}, no text of the CV answers it`, gap: "not in the profile" }[shown];
  const asked = must > 0 ? `must-have in ${must} of ${vacancies}` : `nice-to-have in ${count} of ${vacancies}`;
  return `- ${text} (${asked})${why ? `: ${why}` : ""}${missing ? `. ${missing}` : ""}`;
};

/** What the CV shows of each vacancy, and what it does not and why. */
function printCoverage(root: string, groupId: string): void {
  const [cv, requirements, match] = [readCv(root, groupId), readRequirements(root, groupId), readMatch(root, groupId)];
  const analyses = (readGroup(root, groupId)?.vacancy_ids ?? []).flatMap((id) => readAnalysis(root, id) ?? []);
  if (!cv || !requirements || !match || analyses.length === 0) return;
  const coverage = coverageOf(cv, requirements, match, analyses);
  const print = (title: string, entries: RequirementCoverage[]): void => {
    if (entries.length > 0) console.log(`${title}:\n${entries.map((entry) => missed(entry, analyses.length)).join("\n")}`);
  };
  if (groupStatus(root, groupId).cv.state !== "current") console.log("The CV is out of date: the counts below are for the CV as it is now.");
  console.log("Requirements the CV shows (not a chance of an interview):");
  for (const { vacancy_id, counts } of coverage.vacancies) {
    const analysis = analyses.find((entry) => entry.vacancy_id === vacancy_id);
    const name = [analysis?.company?.value, analysis?.title?.value].filter(Boolean).join(", ") || vacancy_id;
    console.log(`- ${name}: must-have ${counted(counts.must_have)}, nice-to-have ${counted(counts.nice_to_have)}`);
  }
  print("Shown only in part", coverage.requirements.filter(({ shown }) => shown === "partial"));
  print("Not in the CV", coverage.requirements.filter(({ shown }) => shown === "hidden" || shown === "gap"));
  print("Work conditions, not counted", coverage.conditions);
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
  summary: "show the last check of the CV: the verdict, the scores, what fails, what to ask the candidate, and what it shows of each vacancy",
  count: [1, 1],
  run({ root, args: [id = ""] }) {
    printStep("report", groupStatus(root, id).report);
    printReport(root, id);
    printCoverage(root, id);
  },
});
