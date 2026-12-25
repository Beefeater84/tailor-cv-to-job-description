// Whether the results of a group are missing, current or stale, and why.
import type { Input } from "../contract/index.ts";
import { openGroupItems } from "./confirmation.ts";
import type { OpenGroupItem } from "./confirmation.ts";
import { currentInputs, inputChanges } from "./inputs.ts";
import type { Step } from "./inputs.ts";
import { readAnalysis, readConfirmation, readCv, readMatch, readRequirements, requireGroup, requireVacancy } from "./read.ts";
import { openVacancyItems } from "./vacancies.ts";
import type { OpenVacancyItem } from "./vacancies.ts";

export interface StepStatus {
  state: "missing" | "current" | "stale";
  /** Why the result is stale, in words; empty otherwise. */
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
}

/** Everything the candidate must still answer before the CV is written. */
export interface OpenItems {
  vacancies: { vacancy_id: string; items: OpenVacancyItem[] }[];
  /** null while the merge or the match is missing. */
  group: OpenGroupItem[] | null;
}

function status(root: string, step: Step, id: string, file: { inputs: Input[] } | null, upstream: [string, StepStatus][] = []): StepStatus {
  if (!file) return { state: "missing", reasons: [] };
  const reasons = [
    ...inputChanges(file.inputs, currentInputs(root, step, id)),
    ...upstream.filter(([, { state }]) => state === "stale").map(([name]) => `${name} is stale`),
  ];
  return { state: reasons.length > 0 ? "stale" : "current", reasons };
}

export function analysisStatus(root: string, vacancyId: string): StepStatus {
  requireVacancy(root, vacancyId);
  return status(root, "analysis", vacancyId, readAnalysis(root, vacancyId));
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
    readRequirements(root, groupId),
    analyses.map((analysis) => [`the analysis of "${analysis.vacancy_id}"`, analysis]),
  );
  const match = status(root, "match", groupId, readMatch(root, groupId), [["requirements.json", requirements]]);

  const confirmation = status(root, "confirmation", groupId, readConfirmation(root, groupId));
  if (confirmation.state !== "missing") {
    const open = openItems(root, groupId);
    const count = open.vacancies.reduce((sum, { items }) => sum + items.length, open.group?.length ?? 0);
    if (count > 0) confirmation.reasons.push(`${count} item(s) wait for the candidate's answer`);
    if (confirmation.reasons.length > 0) confirmation.state = "stale";
  }
  const cv = status(root, "cv", groupId, readCv(root, groupId), [
    ["requirements.json", requirements],
    ["match.json", match],
  ]);
  return { group_id: groupId, analyses, requirements, match, confirmation, cv };
}
