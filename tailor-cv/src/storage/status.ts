// Whether the results of a group are missing, current or stale, and why.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Input } from "../contract/index.ts";
import { openGroupItems } from "./confirmation.ts";
import type { OpenGroupItem } from "./confirmation.ts";
import { groupDir, isBroken, readUnlessBroken } from "./files.ts";
import { currentInputs, inputChanges } from "./inputs.ts";
import type { Step } from "./inputs.ts";
import { readAnalysis, readConfirmation, readCv, readMatch, readReport, readRequirements, requireGroup, requireVacancy } from "./read.ts";
import { reportChanges } from "./report.ts";
import { openVacancyItems } from "./vacancies.ts";
import type { OpenVacancyItem } from "./vacancies.ts";

export interface StepStatus {
  /** broken: the file does not match its contract; save the result again to replace it. */
  state: "missing" | "current" | "stale" | "broken";
  /** Why the result is stale or broken, in words; empty otherwise. */
  reasons: string[];
}

/** The state of every result of a group. A result built from a stale one is stale too. */
export interface GroupStatus {
  group_id: string;
  analyses: ({ vacancy_id: string } & StepStatus)[];
  requirements: StepStatus;
  match: StepStatus;
  /** missing: never confirmed. stale: something is open, see openItems. */
  confirmation: StepStatus;
  cv: StepStatus;
  /** The check of the CV: stale when it is about another cv.json, another PDF or fewer questions. */
  report: StepStatus;
}

/** Everything the candidate must still answer before the CV is written. */
export interface OpenItems {
  vacancies: { vacancy_id: string; items: OpenVacancyItem[] }[];
  /** null while the merge or the match is missing. */
  group: OpenGroupItem[] | null;
}

/** Reasons from the results a file is built from. */
function upstreamReasons(upstream: [string, StepStatus][]): string[] {
  return upstream.filter(([, { state }]) => state === "stale" || state === "broken").map(([name, { state }]) => `${name} is ${state}`);
}

function status(
  root: string,
  step: Step,
  id: string,
  read: (root: string, id: string) => { inputs: Input[] } | null,
  upstream: [string, StepStatus][] = [],
): StepStatus {
  let file: { inputs: Input[] } | null;
  try {
    file = read(root, id);
  } catch (error) {
    if (isBroken(error)) return { state: "broken", reasons: [error.message] };
    throw error;
  }
  if (!file) return { state: "missing", reasons: [] };
  const reasons = [
    ...inputChanges(file.inputs, currentInputs(root, step, id)),
    ...upstreamReasons(upstream),
  ];
  return { state: reasons.length > 0 ? "stale" : "current", reasons };
}

export function analysisStatus(root: string, vacancyId: string): StepStatus {
  return status(root, "analysis", vacancyId, readAnalysis);
}

/** The open items of a group and of its analysed vacancies. */
export function openItems(root: string, groupId: string): OpenItems {
  const vacancies = (requireGroup(root, groupId).vacancy_ids ?? []).flatMap((vacancyId) => {
    const analysis = readAnalysis(root, vacancyId);
    const items = analysis ? openVacancyItems(requireVacancy(root, vacancyId), analysis) : [];
    return items.length > 0 ? [{ vacancy_id: vacancyId, items }] : [];
  });
  const requirements = readRequirements(root, groupId);
  const match = readMatch(root, groupId);
  const group = requirements && match ? openGroupItems(requirements, match, readConfirmation(root, groupId)) : null;
  return { vacancies, group };
}

export function groupStatus(root: string, groupId: string): GroupStatus {
  const vacancyIds = requireGroup(root, groupId).vacancy_ids ?? [];
  const analyses = vacancyIds.map((vacancy_id) => ({ vacancy_id, ...analysisStatus(root, vacancy_id) }));
  const requirements = status(
    root,
    "requirements",
    groupId,
    readRequirements,
    analyses.map((analysis) => [`the analysis of "${analysis.vacancy_id}"`, analysis]),
  );
  const match = status(root, "match", groupId, readMatch, [["requirements.json", requirements]]);

  const confirmation = confirmationStatus(root, groupId, [
    ["requirements.json", requirements],
    ["match.json", match],
  ]);
  const cv = status(root, "cv", groupId, readCv, [
    ["requirements.json", requirements],
    ["match.json", match],
    ["confirmation.json", confirmation],
  ]);
  return { group_id: groupId, analyses, requirements, match, confirmation, cv, report: reportStatus(root, groupId, cv) };
}

function reportStatus(root: string, groupId: string, cv: StepStatus): StepStatus {
  try {
    const report = readReport(root, groupId);
    if (!report) return { state: "missing", reasons: [] };
    const reasons = [...reportChanges(root, report), ...upstreamReasons([["cv.json", cv]])];
    return { state: reasons.length > 0 ? "stale" : "current", reasons };
  } catch (error) {
    if (isBroken(error)) return { state: "broken", reasons: [error.message] };
    throw error;
  }
}

/**
 * The confirmation is current when nothing waits for an answer. Its recorded inputs do not matter here: each answer has
 * the hash of what was confirmed, so a change that reaches no item asks nothing.
 */
function confirmationStatus(root: string, groupId: string, upstream: [string, StepStatus][]): StepStatus {
  try {
    if (!readConfirmation(root, groupId)) return { state: "missing", reasons: [] };
  } catch (error) {
    if (isBroken(error)) return { state: "broken", reasons: [error.message] };
    throw error;
  }
  const reasons = upstreamReasons(upstream);
  // Broken files are already in the reasons of the results above.
  const open = readUnlessBroken(() => openItems(root, groupId));
  if (!open) reasons.push("a file it depends on is broken");
  else {
    const count = open.vacancies.reduce((sum, { items }) => sum + items.length, open.group?.length ?? 0);
    if (count > 0) reasons.push(`${count} item(s) wait for the candidate's answer`);
  }
  return { state: reasons.length > 0 ? "stale" : "current", reasons };
}

/** Whether the group has a CV or a history, which deleting the group would delete too. Reads no file. */
export function hasCv(root: string, groupId: string): boolean {
  return ["cv.json", "CV.pdf", "history"].some((name) => existsSync(join(groupDir(root, groupId), name)));
}
