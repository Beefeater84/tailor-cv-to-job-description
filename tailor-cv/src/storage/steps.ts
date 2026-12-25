// Accepts the results of the group's steps: merge, match, confirmation, CV. Nothing is written unless it is valid.
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import {
  ContractError,
  WRITER_VERSION,
  checkMembers,
  mergeAnalyses,
  requirementsDraft,
  validateConfirmation,
  validateCv,
  validateDraft,
  validateMatch,
  validateRequirements,
} from "../contract/index.ts";
import type {
  CandidateProfile,
  ConfirmationItem,
  GroupConfirmation,
  GroupMatch,
  GroupRequirements,
  Input,
  RequirementsDraft,
  ReviewDecision,
  TailoredCv,
  VacancyAnalysis,
} from "../contract/index.ts";
import { applyConfirmation, groupItems, openGroupItems } from "./confirmation.ts";
import { StorageError, groupDir, retryLocked, writeJson } from "./files.ts";
import { inputChanges, stepInputs } from "./inputs.ts";
import { readAnalysis, readConfirmation, readMatch, readProfile, readRequirements, requireGroup, requireVacancy } from "./read.ts";
import { analysisStatus, groupStatus } from "./status.ts";
import type { StepStatus } from "./status.ts";
import { checkAnswerList, inputsToRecord } from "./vacancies.ts";
import type { AnswerOptions, SaveOptions } from "./vacancies.ts";

function requireCurrent(name: string, { state, reasons }: StepStatus): void {
  if (state === "current") return;
  throw new StorageError("not_ready", `${name} is ${state}${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}`);
}

function groupAnalyses(root: string, groupId: string): VacancyAnalysis[] {
  const ids = requireGroup(root, groupId).vacancy_ids;
  if (!ids) throw new StorageError("not_ready", `The group has no vacancies: ${groupId}`);
  return ids.map((id) => {
    requireCurrent(`The analysis of "${id}"`, analysisStatus(root, id));
    return readAnalysis(root, id) as VacancyAnalysis;
  });
}

/**
 * Accepts the merge of a group: checks that every requirement of every vacancy is in exactly one merged requirement,
 * counts, and writes `requirements.json`. The candidate's earlier answers about the title, the seniority and the
 * problems are applied again.
 */
export function saveRequirements(root: string, groupId: string, draft: unknown, options: SaveOptions = {}): GroupRequirements {
  const analyses = groupAnalyses(root, groupId);
  const checked = validateDraft("requirements", draft);
  const violations = checkMembers(checked, analyses);
  if (violations.length > 0) throw new ContractError("Draft of requirements.json", violations);
  const content = applyConfirmation(checked, readConfirmation(root, groupId)?.items ?? []);
  const file: GroupRequirements = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    created_at: (options.now ?? new Date()).toISOString(),
    usage: options.usage ?? null,
    inputs: inputsToRecord(root, "requirements", groupId, options),
    ...mergeAnalyses(content, analyses),
  };
  validateRequirements(file, { analyses });
  writeJson(join(groupDir(root, groupId), "requirements.json"), file);
  return file;
}

/**
 * Counts again without a model: takes the stored merge, drops the vacancies that left the group and derives the rest
 * from the current analyses. Fails, listing the requirements without a place, when a new merge is needed.
 */
export function refreshRequirements(root: string, groupId: string, options: Pick<SaveOptions, "now"> = {}): GroupRequirements {
  const ids = requireGroup(root, groupId).vacancy_ids ?? [];
  const stored = readRequirements(root, groupId);
  if (!stored) throw new StorageError("not_ready", `The group has no merged requirements yet: ${groupId}`);
  const keep = <M extends { vacancy_id: string }, T extends { members: M[] }>(list: T[]): T[] =>
    list
      .map((entry) => ({ ...entry, members: entry.members.filter((m) => ids.includes(m.vacancy_id)) }))
      .filter(({ members }) => members.length > 0);
  const old = requirementsDraft(stored);
  const problems = keep(old.problems ?? []);
  const draft: RequirementsDraft = { ...old, requirements: keep(old.requirements), problems: problems.length > 0 ? problems : null };
  return saveRequirements(root, groupId, draft, { ...options, usage: stored.usage });
}

function requireProfile(root: string): CandidateProfile {
  const profile = readProfile(root);
  if (!profile) throw new StorageError("not_ready", "There is no candidate profile yet: profile/profile.json");
  return profile;
}

export interface SaveMatchOptions extends SaveOptions {
  /**
   * The merge and the match ran again only because the candidate's answers were saved. Requirements and matches that
   * changed count as confirmed (`via: "rerun"`). A changed title, seniority or problem is a new proposal and stays open.
   */
  afterAnswers?: boolean;
}

/** Accepts the match of a group and writes `match.json`, in the order of `requirements.json`. */
export function saveMatch(root: string, groupId: string, draft: unknown, options: SaveMatchOptions = {}): GroupMatch {
  requireCurrent("requirements.json", groupStatus(root, groupId).requirements);
  const requirements = readRequirements(root, groupId) as GroupRequirements;
  const profile = requireProfile(root);
  const { matches } = validateDraft("match", draft);
  const order = new Map(requirements.requirements.map(({ id }, i) => [id, i]));
  const file: GroupMatch = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    created_at: (options.now ?? new Date()).toISOString(),
    usage: options.usage ?? null,
    inputs: inputsToRecord(root, "match", groupId, options),
    matches: [...matches].sort((a, b) => (order.get(a.requirement_id) ?? 0) - (order.get(b.requirement_id) ?? 0)),
  };
  // Check in the order of the draft, so the paths of the violations are those of the draft.
  validateMatch({ ...file, matches }, { requirements, profile });

  const carried = options.afterAnswers ? carryConfirmation(root, groupId, requirements, file) : null;
  writeJson(join(groupDir(root, groupId), "match.json"), file);
  if (carried) writeJson(join(groupDir(root, groupId), "confirmation.json"), carried);
  return file;
}

function carryConfirmation(root: string, groupId: string, requirements: GroupRequirements, match: GroupMatch): GroupConfirmation {
  const confirmation = readConfirmation(root, groupId);
  if (!confirmation) throw new StorageError("not_ready", "The candidate has not confirmed the group yet");
  const changes = inputChanges(confirmation.inputs, stepInputs(root, "confirmation", groupId));
  if (changes.length > 0) {
    throw new StorageError("not_ready", `The group is not the one the candidate confirmed: ${changes.join("; ")}`);
  }
  const items = new Map(confirmation.items.map((entry) => [entry.item, entry]));
  const date = confirmation.confirmed_at.slice(0, 10);
  for (const { item, reason } of openGroupItems(requirements, match, confirmation)) {
    if (!item.startsWith("requirements/")) continue;
    const { sha256 } = groupItems(requirements, match).find((entry) => entry.item === item) as { sha256: string };
    const old = items.get(item);
    // A correction with no effect stays open: the step did not follow the candidate's answer.
    if (reason === "correction") continue;
    items.set(item, old ? { ...old, sha256, via: "rerun" } : { item, decision: "confirmed", answer: null, sha256, date, via: "rerun" });
  }
  return validateConfirmation({ ...confirmation, items: pruned([...items.values()], requirements, match) });
}

/** Without the answers about items that are gone. A skipped problem is gone because it was skipped, so it is kept. */
function pruned(items: ConfirmationItem[], requirements: GroupRequirements, match: GroupMatch): ConfirmationItem[] {
  const known = new Set(groupItems(requirements, match).map(({ item }) => item));
  return items.filter(({ item, decision }) => known.has(item) || (item.startsWith("problems/") && decision !== "confirmed"));
}

/** An answer of the candidate about a group. `answer` is given only with "corrected". */
export interface GroupAnswer {
  item: string;
  decision: ReviewDecision;
  answer?: string | null;
}

/**
 * Stores the candidate's answers about the merge, the match and the gaps in `confirmation.json`. A corrected title,
 * seniority or problem is applied to `requirements.json` at once; a corrected requirement or match stays open until
 * the merge or the match runs again.
 */
export function confirmGroup(root: string, groupId: string, answers: GroupAnswer[], options: AnswerOptions = {}): GroupConfirmation {
  const contract = "Answers about the group";
  checkAnswerList(answers, contract, "answer");
  const { requirements: merge, match: matched } = groupStatus(root, groupId);
  requireCurrent("requirements.json", merge);
  requireCurrent("match.json", matched);
  const requirements = readRequirements(root, groupId) as GroupRequirements;
  const match = readMatch(root, groupId) as GroupMatch;
  const previous = readConfirmation(root, groupId);

  const all = [...answers];
  if (options.rest) {
    for (const { item, reason, value } of openGroupItems(requirements, match, previous)) {
      if (reason === "correction" || answers.some((answer) => answer.item === item)) continue;
      all.push({ item, decision: value === null ? "skipped" : "confirmed" });
    }
  }

  const now = (options.now ?? new Date()).toISOString();
  const shown = new Map(groupItems(requirements, match).map((entry) => [entry.item, entry]));
  const violations: string[] = [];
  const entries = all.map(({ item, decision, answer }, i): ConfirmationItem => {
    const current = shown.get(item);
    const fail = (message: string): void => void violations.push(`/${i} (${item}): ${message}`);
    if (all.findIndex((other) => other.item === item) < i) fail("answered twice");
    if (!current) fail("the group has no such item");
    else if (decision === "corrected") {
      if (typeof answer !== "string" || answer.trim() === "") fail("answer must be a text");
    } else if (answer !== undefined && answer !== null) fail(`answer is only for "corrected"`);
    else if (decision === "confirmed" && current.value === null) fail("there is no value to confirm");
    else if (decision === "skipped" && item === "target_title") fail("the target title cannot be skipped");
    return {
      item,
      decision,
      answer: decision === "corrected" ? (answer ?? null) : null,
      sha256: current?.sha256 ?? "",
      date: now.slice(0, 10),
      via: "candidate",
    };
  });
  if (violations.length > 0) throw new ContractError(contract, violations);
  if (entries.length === 0) {
    if (previous) return previous;
    throw new ContractError(contract, ["/: there is no answer"]);
  }

  const replaced = new Set(entries.map(({ item }) => item));
  const items = [...(previous?.items ?? []).filter(({ item }) => !replaced.has(item)), ...entries];
  const applied = applyConfirmation(requirements, items);
  // The hash covers the value after the answer: the corrected title is what the candidate confirmed.
  const hashes = new Map(groupItems(applied, match).map(({ item, sha256 }) => [item, sha256]));
  const file = validateConfirmation({
    schema_version: WRITER_VERSION,
    group_id: groupId,
    confirmed_at: now,
    inputs: stepInputs(root, "confirmation", groupId),
    items: pruned(
      items.map((entry) => (replaced.has(entry.item) ? { ...entry, sha256: hashes.get(entry.item) ?? entry.sha256 } : entry)),
      applied,
      match,
    ),
  });
  // In this order an interruption leaves items open, never a confirmation of something not shown.
  writeJson(join(groupDir(root, groupId), "confirmation.json"), file);
  writeJson(join(groupDir(root, groupId), "requirements.json"), validateRequirements(applied));
  return file;
}

/** The files of a generated CV. The PDF first: it is the one another program may hold open. */
const RESULT_FILES = ["CV.pdf", "pdf-report.json", "report.json", "cv.json"];

/**
 * Moves the current CV and its reports to `history/<timestamp>/`. Returns the name of that folder, or null when the
 * group has no CV. `saveCv` calls it before it writes a new CV.
 */
export function archiveCv(root: string, groupId: string, options: Pick<SaveOptions, "now"> = {}): string | null {
  requireGroup(root, groupId);
  const dir = groupDir(root, groupId);
  const present = RESULT_FILES.filter((name) => existsSync(join(dir, name)));
  if (present.length === 0) return null;
  mkdirSync(join(dir, "history"), { recursive: true });
  // ":" and "." are not safe in a Windows folder name.
  const time = (options.now ?? new Date()).toISOString().replace(/[:.]/g, "-");
  let name = time;
  for (let n = 2; existsSync(join(dir, "history", name)); n++) name = `${time}-${n}`;
  const target = join(dir, "history", name);
  mkdirSync(target);
  const moved: string[] = [];
  try {
    for (const file of present) {
      retryLocked(join(dir, file), () => renameSync(join(dir, file), join(target, file)));
      moved.push(file);
    }
  } catch (error) {
    // All or nothing: put back what was moved.
    for (const file of moved) renameSync(join(target, file), join(dir, file));
    rmdirSync(target);
    throw error;
  }
  return name;
}

/** Names of the folders in `history/`, newest first. */
export function listHistory(root: string, groupId: string): string[] {
  requireGroup(root, groupId);
  const dir = join(groupDir(root, groupId), "history");
  return existsSync(dir) ? readdirSync(dir).sort().reverse() : [];
}

export interface SaveCvOptions extends SaveOptions {
  /** An edit of the current CV (validator retry, humanizer): replaces cv.json and puts nothing in the history. */
  revision?: boolean;
}

/** Accepts the tailored CV of a group. Needs a current merge and match and every question answered. */
export function saveCv(root: string, groupId: string, draft: unknown, options: SaveCvOptions = {}): TailoredCv {
  const status = groupStatus(root, groupId);
  requireCurrent("requirements.json", status.requirements);
  requireCurrent("match.json", status.match);
  requireCurrent("confirmation.json", status.confirmation);
  if (options.revision) requireCurrent("cv.json", status.cv);
  const requirements = readRequirements(root, groupId) as GroupRequirements;
  const content = validateDraft("cv", draft);
  const inputs: Input[] = inputsToRecord(root, "cv", groupId, options);
  const file: TailoredCv = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    created_at: (options.now ?? new Date()).toISOString(),
    usage: options.usage ?? null,
    inputs,
    sources: (requireGroup(root, groupId).vacancy_ids ?? []).map((vacancy_id) => ({
      vacancy_id,
      source_url: requireVacancy(root, vacancy_id).source_url,
    })),
    ...content,
  };
  validateCv(file, { requirements, profile: requireProfile(root) });
  if (!options.revision) archiveCv(root, groupId, options);
  writeJson(join(groupDir(root, groupId), "cv.json"), file);
  return file;
}

