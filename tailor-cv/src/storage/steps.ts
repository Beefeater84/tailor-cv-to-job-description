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
  ProfileQuestion,
  RequirementsDraft,
  ReviewDecision,
  TailoredCv,
  VacancyAnalysis,
} from "../contract/index.ts";
import { applyConfirmation, groupItems, openGroupItems } from "./confirmation.ts";
import { StorageError, groupDir, readUnlessBroken, replaceJson, retryLocked, writeJson } from "./files.ts";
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
  const content = applyConfirmation(checked, readUnlessBroken(() => readConfirmation(root, groupId))?.items ?? []);
  const file: GroupRequirements = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    created_at: (options.now ?? new Date()).toISOString(),
    usage: options.usage ?? null,
    inputs: inputsToRecord(root, "requirements", groupId, options),
    ...mergeAnalyses(content, analyses),
  };
  validateRequirements(file, { analyses });
  const path = join(groupDir(root, groupId), "requirements.json");
  replaceJson(path, file, readUnlessBroken(() => [readRequirements(root, groupId)]) === null);
  return file;
}

/**
 * Counts again without a model: takes the stored merge, drops the vacancies that left the group and the requirements
 * and problems that left their analysis, and derives the rest from the current analyses. Fails, listing the requirements without a place, when a new merge is needed.
 */
export function refreshRequirements(root: string, groupId: string, options: Pick<SaveOptions, "now"> = {}): GroupRequirements {
  const stored = readRequirements(root, groupId);
  if (!stored) throw new StorageError("not_ready", `The group has no merged requirements yet: ${groupId}`);
  const analyses = groupAnalyses(root, groupId);
  const known = new Set(
    analyses.flatMap((a) => [...a.requirements, ...(a.problems ?? [])].map(({ id }) => `${a.vacancy_id}/${id}`)),
  );
  const keep = <M extends { vacancy_id: string }, T>(list: (T & { members: M[] })[], idOf: (member: M) => string): (T & { members: M[] })[] =>
    list
      .map((entry) => ({ ...entry, members: entry.members.filter((m) => known.has(`${m.vacancy_id}/${idOf(m)}`)) }))
      .filter(({ members }) => members.length > 0);
  const old = requirementsDraft(stored);
  const problems = keep(old.problems ?? [], (m) => m.problem_id);
  const draft: RequirementsDraft = { ...old, requirements: keep(old.requirements, (m) => m.requirement_id), problems: problems.length > 0 ? problems : null };
  return saveRequirements(root, groupId, draft, { ...options, usage: stored.usage });
}

/**
 * Problems of the vacancies that are in no problem of the group and that the candidate did not skip there. The merge may
 * have left them out, or they came back after it; only a new merge can take them in.
 */
export function unplacedProblems(root: string, groupId: string): { vacancy_id: string; problem_id: string; text: string }[] {
  const requirements = readRequirements(root, groupId);
  if (!requirements) return [];
  const skipped = (readUnlessBroken(() => readConfirmation(root, groupId))?.items ?? []).flatMap(({ decision, members }) => (decision === "skipped" ? (members ?? []) : []));
  const placed = [...(requirements.problems ?? []).flatMap(({ members }) => members), ...skipped];
  return (requireGroup(root, groupId).vacancy_ids ?? []).flatMap((vacancy_id) =>
    (readUnlessBroken(() => readAnalysis(root, vacancy_id))?.problems ?? [])
      .filter(({ id }) => !placed.some((member) => member.vacancy_id === vacancy_id && member.problem_id === id))
      .map(({ id, text }) => ({ vacancy_id, problem_id: id, text })),
  );
}

function requireProfile(root: string): CandidateProfile {
  const profile = readProfile(root);
  if (!profile) throw new StorageError("not_ready", "There is no candidate profile yet: profile/profile.json");
  return profile;
}

export interface SaveMatchOptions extends SaveOptions {
  /**
   * The one merge and match that follow the candidate's answers. Requirements and matches that changed count as
   * confirmed (`via: "rerun"`). Allowed only while `rerun_allowed` in confirmation.json is true. A changed title,
   * seniority or problem is a new proposal and stays open.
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
  const path = join(groupDir(root, groupId), "match.json");
  const confirmation = readUnlessBroken(() => readConfirmation(root, groupId));
  // Closed first: an interruption then asks once more, it never confirms something unseen later.
  closeRerun(root, groupId, confirmation);
  replaceJson(path, file, readUnlessBroken(() => [readMatch(root, groupId)]) === null);
  if (carried) writeJson(join(groupDir(root, groupId), "confirmation.json"), carried);
  return file;
}

/** Ends the permission for the one rerun after the answers. */
function closeRerun(root: string, groupId: string, confirmation: GroupConfirmation | null): void {
  if (!confirmation?.rerun_allowed) return;
  writeJson(join(groupDir(root, groupId), "confirmation.json"), { ...confirmation, rerun_allowed: false });
}

function carryConfirmation(root: string, groupId: string, requirements: GroupRequirements, match: GroupMatch): GroupConfirmation {
  const confirmation = readConfirmation(root, groupId);
  if (!confirmation) throw new StorageError("not_ready", "The candidate has not confirmed the group yet");
  if (!confirmation.rerun_allowed) {
    throw new StorageError(
      "not_ready",
      "No rerun without a question is allowed: not every item was answered, or a match was already saved after the answers. Save the match without this option and ask the candidate what is open.",
    );
  }
  const changes = inputChanges(confirmation.inputs, stepInputs(root, "confirmation", groupId));
  if (changes.length > 0) {
    throw new StorageError("not_ready", `The group is not the one the candidate confirmed: ${changes.join("; ")}`);
  }
  const items = new Map((confirmation.items ?? []).map((entry) => [entry.item, entry]));
  const date = confirmation.confirmed_at.slice(0, 10);
  const open = openGroupItems(requirements, match, confirmation);
  const ignored = open.filter(({ reason }) => reason === "correction");
  if (ignored.length > 0) {
    throw new ContractError(
      "Draft of match.json",
      ignored.map(({ item }) => `/matches: "${item.split("/")[1]}" was corrected by the candidate, and neither the merge nor the match changed it`),
    );
  }
  for (const { item } of open) {
    if (!item.startsWith("requirements/")) continue;
    const { sha256 } = groupItems(requirements, match).find((entry) => entry.item === item) as { sha256: string };
    const old = items.get(item);
    items.set(item, old ? { ...old, sha256, via: "rerun" } : { item, decision: "confirmed", answer: null, proposed: null, members: null, sha256, date, via: "rerun" });
  }
  return validateConfirmation({ ...confirmation, items: pruned([...items.values()], requirements, match), rerun_allowed: false });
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
  const previous = readUnlessBroken(() => readConfirmation(root, groupId));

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
    const before = previous?.items?.find((entry) => entry.item === item);
    const seen = shown.get(item);
    // A skipped item has no value any more; the candidate now answers what was proposed.
    const skipped = before?.decision === "skipped" && (seen?.value ?? null) === null ? before : null;
    const current = skipped ? { value: skipped.proposed, sha256: skipped.sha256 } : seen;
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
      proposed: current?.value ?? null,
      members:
        decision === "skipped" ? (skipped?.members ?? requirements.problems?.find(({ id }) => item === `problems/${id}`)?.members ?? null) : null,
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
  const restored = withoutSkips(root, groupId, requirements, previous?.items ?? [], entries);
  const items = [...(previous?.items ?? []).filter(({ item }) => !replaced.has(item)), ...entries];
  const applied = applyConfirmation(restored, items);
  // The hash covers the value after the answer: the corrected title is what the candidate confirmed.
  const hashes = new Map(groupItems(applied, match).map((entry) => [entry.item, entry]));
  const hashFor = ({ item, decision, sha256 }: ConfirmationItem): string => {
    const found = hashes.get(item);
    return (decision === "corrected" ? found?.content : undefined) ?? found?.sha256 ?? sha256;
  };
  const answered: GroupConfirmation = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    confirmed_at: now,
    inputs: stepInputs(root, "confirmation", groupId),
    profile_questions: previous?.profile_questions ?? null,
    rerun_allowed: false,
    items: pruned(
      items.map((entry) => (replaced.has(entry.item) ? { ...entry, sha256: hashFor(entry) } : entry)),
      applied,
      match,
    ),
  };
  const merged = validateRequirements(applied);
  const file = validateConfirmation({ ...answered, rerun_allowed: allAnswered(applied, match, answered) });
  // In this order an interruption leaves items open, never a confirmation of something not shown.
  replaceJson(join(groupDir(root, groupId), "confirmation.json"), file, previous === null);
  writeJson(join(groupDir(root, groupId), "requirements.json"), merged);
  return file;
}

/** Whether the candidate has answered everything about this merge and match. An answer that corrects one counts. */
function allAnswered(requirements: GroupRequirements, match: GroupMatch, confirmation: GroupConfirmation): boolean {
  return openGroupItems(requirements, match, confirmation).every(({ reason }) => reason === "correction");
}

/** The merge with the seniority and the problems that were skipped before and are answered now. */
function withoutSkips(
  root: string,
  groupId: string,
  requirements: GroupRequirements,
  previous: ConfirmationItem[],
  entries: ConfirmationItem[],
): GroupRequirements {
  const analyses = groupAnalyses(root, groupId);
  const result = { ...requirements };
  const violations: string[] = [];
  for (const { item, decision, proposed } of entries) {
    const before = previous.find((entry) => entry.item === item);
    if (decision === "skipped" || before?.decision !== "skipped") continue;
    if (item === "seniority") result.seniority ??= proposed;
    const id = item.split("/")[1];
    if (!item.startsWith("problems/") || !id || result.problems?.some((problem) => problem.id === id)) continue;
    const used = (result.problems ?? []).flatMap(({ members }) => members.map((m) => `${m.vacancy_id}/${m.problem_id}`));
    const members = (before.members ?? []).filter(
      (m) =>
        !used.includes(`${m.vacancy_id}/${m.problem_id}`) &&
        analyses.some((a) => a.vacancy_id === m.vacancy_id && a.problems?.some((problem) => problem.id === m.problem_id)),
    );
    if (members.length === 0) violations.push(`/ (${item}): the vacancies of the group no longer have it`);
    else result.problems = [...(result.problems ?? []), { id, text: proposed ?? "", members }];
  }
  if ((result.problems?.length ?? 0) > 3) violations.push("/ (problems): a group keeps at most three problems, skip another one first");
  if (violations.length > 0) throw new ContractError("Answers about the group", violations);
  return result;
}

/** A question about the profile as it is given to `recordProfileQuestions`; the date is added by code. */
export type AskedProfileQuestion = Omit<ProfileQuestion, "date">;

/** The fields of a unit of the profile, or null when there is no such unit. */
function unitFields(profile: CandidateProfile, unit: string): string[] | null {
  if (unit === "person" || unit === "search" || unit === "contacts") return Object.keys(profile[unit]);
  const units = [
    ...(profile.jobs ?? []),
    ...(profile.jobs ?? []).flatMap((job) => job.projects),
    ...(profile.projects ?? []),
    ...(profile.achievements ?? []),
    ...(profile.skills ?? []),
    ...(profile.period_notes ?? []),
  ];
  const found = units.find(({ id }) => id === unit);
  return found ? Object.keys(found) : null;
}

/** Blocks of the profile that can get a new entry. */
const PROFILE_BLOCKS = ["skills", "achievements", "jobs", "projects", "period_notes", "languages", "education", "hobbies"];

/**
 * Records the questions about the profile the candidate was asked, also the skipped ones, in `confirmation.json`
 * (ADR 43). A question with a known id replaces its record. Save the facts themselves in the profile after this call.
 * Nothing here blocks the CV.
 */
export function recordProfileQuestions(
  root: string,
  groupId: string,
  questions: AskedProfileQuestion[],
  options: Pick<SaveOptions, "now"> = {},
): GroupConfirmation {
  const contract = "Questions about the profile";
  if (!Array.isArray(questions) || questions.length === 0) throw new ContractError(contract, ["/: must be a list with at least one question"]);
  const profile = requireProfile(root);
  const requirements = readRequirements(root, groupId);
  const match = readMatch(root, groupId);
  const previous = readConfirmation(root, groupId);
  const now = (options.now ?? new Date()).toISOString();
  const asked = questions.map((question) => ({ ...question, date: now.slice(0, 10) }));
  const kept = (previous?.profile_questions ?? []).filter(({ id }) => !asked.some((question) => question.id === id));
  const file: GroupConfirmation = validateConfirmation({
    ...(previous ?? {
      schema_version: WRITER_VERSION,
      group_id: groupId,
      confirmed_at: now,
      inputs: stepInputs(root, "confirmation", groupId),
      items: null,
      rerun_allowed: false,
    }),
    profile_questions: [...kept, ...asked],
  });
  const violations = asked.flatMap(({ unit, field, requirement_id }, i) => {
    const found: string[] = [];
    const fields = unit === null ? PROFILE_BLOCKS : unitFields(profile, unit);
    if (!fields) found.push(`/${i}/unit: unknown profile unit "${unit}"`);
    else if (!fields.includes(field)) found.push(`/${i}/field: ${unit === null ? "the profile has no block" : `"${unit}" has no field`} "${field}"`);
    if (requirement_id !== null && !requirements?.requirements.some(({ id }) => id === requirement_id)) {
      found.push(`/${i}/requirement_id: unknown merged requirement "${requirement_id}"`);
    }
    return found;
  });
  if (violations.length > 0) throw new ContractError(contract, violations);
  // A new fact changes the match; when everything about the current merge was answered, that match needs no second
  // confirmation. A stale merge does not count: the candidate has not seen the new one.
  const { state } = groupStatus(root, groupId).requirements;
  if (requirements && match && state === "current" && asked.some(({ decision }) => decision === "answered") && allAnswered(requirements, match, file)) {
    file.rerun_allowed = true;
    file.inputs = stepInputs(root, "confirmation", groupId);
  }
  writeJson(join(groupDir(root, groupId), "confirmation.json"), file);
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
  // The answers are used up: a later change of the profile or the match is a new question.
  closeRerun(root, groupId, readConfirmation(root, groupId));
  if (!options.revision) archiveCv(root, groupId, options);
  writeJson(join(groupDir(root, groupId), "cv.json"), file);
  return file;
}

