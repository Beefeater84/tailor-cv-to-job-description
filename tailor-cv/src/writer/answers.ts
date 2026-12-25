// The candidate's answers of one confirmation, saved in the one order that works: the group, its vacancies, the record
// of the questions about the profile, then the profile itself. All of them are tried on a copy first, so that a wrong
// answer saves nothing.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { ContractError } from "../contract/index.ts";
import { describeChange, oldNumbersLeft } from "../profile/changes.ts";
import type { ProfileChange } from "../profile/changes.ts";
import {
  StorageError,
  answerVacancy,
  confirmGroup,
  keepFiles,
  openItems,
  profileDir,
  readGroup,
  readRequirements,
  recordProfileQuestions,
  updateProfile,
} from "../storage/index.ts";
import type { AskedProfileQuestion, GroupAnswer, VacancyAnswer } from "../storage/index.ts";
import { groupMissingFacts, shownHash } from "./overview.ts";

export interface GroupAnswers {
  /** From the file of `group:overview`: which version of the items the candidate saw. */
  shown: string;
  group: GroupAnswer[];
  /** By vacancy id. */
  vacancies: Record<string, VacancyAnswer[]>;
  /** Every question about the profile that was asked, also the skipped ones. */
  profile_questions: AskedProfileQuestion[];
  /** The facts of the answers, in the form of the profile. */
  profile_changes: ProfileChange[];
  /** The candidate has seen everything else and agrees: proposals are confirmed as shown, missing optional values are skipped. */
  rest: boolean;
}

export interface SavedAnswers {
  /** What changed in the profile, in words. */
  profile: string[];
  /** Places of the profile that still say what a correction took back. */
  old_numbers: string[];
  /** Questions the overview had and the answers do not mention: nobody can tell later that they were asked. */
  not_recorded: string[];
}

function checkShape(value: unknown): GroupAnswers {
  const { shown, group, vacancies, profile_questions, profile_changes, rest, ...unknown } = (value ?? {}) as Partial<Record<keyof GroupAnswers, unknown>>;
  const violations = [
    ...Object.keys(unknown).map((key) => `/: unknown key "${key}"`),
    ...Object.entries({ group, profile_questions, profile_changes }).flatMap(([key, list]) => (Array.isArray(list) ? [] : [`/${key}: must be a list`])),
    ...(vacancies !== null && typeof vacancies === "object" && Object.values(vacancies).every(Array.isArray) ? [] : ["/vacancies: must have a list for each vacancy id"]),
    ...(typeof shown === "string" ? [] : ["/shown: must be the value group:overview wrote, answer in its file"]),
    ...(typeof rest === "boolean" ? [] : ["/rest: must be true or false"]),
    ...(Array.isArray(profile_questions) ? profile_questions : []).flatMap((question: { decision?: unknown } | null, i) =>
      question?.decision === "answered" || question?.decision === "skipped" ? [] : [`/profile_questions/${i}/decision: say answered or skipped, or take the question out when it was not asked`],
    ),
  ];
  if (violations.length > 0) throw new ContractError("Answers of the candidate", violations);
  return value as GroupAnswers;
}

function save(root: string, groupId: string, answers: GroupAnswers, now: Date): Pick<SavedAnswers, "profile" | "old_numbers"> {
  const { rest } = answers;
  const open = openItems(root, groupId);
  const problems = readRequirements(root, groupId)?.problems ?? [];
  if (answers.group.length > 0 || (rest && (open.group ?? []).some(({ reason }) => reason !== "correction"))) {
    confirmGroup(root, groupId, answers.group, { rest, now });
  }
  for (const vacancyId of readGroup(root, groupId)?.vacancy_ids ?? []) {
    const waiting = open.vacancies.find(({ vacancy_id }) => vacancy_id === vacancyId)?.items ?? [];
    const given = answers.vacancies[vacancyId] ?? [];
    // A problem is shown once, as the group's: the answer about it is also the answer about the vacancy's.
    const shared = answers.group.flatMap(({ item, decision, answer }): VacancyAnswer[] => {
      const members = problems.find(({ id }) => item === `problems/${id}`)?.members ?? [];
      return members
        .filter((m) => m.vacancy_id === vacancyId && waiting.some((entry) => entry.item === `problems/${m.problem_id}`))
        .filter((m) => !given.some((entry) => entry.item === `problems/${m.problem_id}`))
        .map((m) => ({ item: `problems/${m.problem_id}`, decision, ...(decision === "corrected" ? { value: answer ?? null } : {}) }));
    });
    const all = [...given, ...shared];
    if (all.length > 0 || (rest && waiting.length > 0)) answerVacancy(root, vacancyId, all, { rest, now });
  }
  if (answers.profile_questions.length > 0) recordProfileQuestions(root, groupId, answers.profile_questions, { now });
  if (answers.profile_changes.length === 0) return { profile: [], old_numbers: [] };
  const { profile, applied } = updateProfile(root, answers.profile_changes, { now });
  return { profile: applied.map(describeChange), old_numbers: oldNumbersLeft(profile, applied) };
}

/** Saves the answers of the candidate about a group. Throws ContractError or StorageError, and then nothing is saved. */
export function answerGroup(root: string, groupId: string, value: unknown, { now = new Date() }: { now?: Date } = {}): SavedAnswers {
  const answers = checkShape(value);
  const vacancyIds = readGroup(root, groupId)?.vacancy_ids ?? [];
  const strangers = Object.keys(answers.vacancies).filter((id) => !vacancyIds.includes(id));
  if (strangers.length > 0) throw new ContractError("Answers of the candidate", strangers.map((id) => `/vacancies: "${id}" is not in the group`));
  if (answers.shown !== shownHash(root, groupId)) {
    throw new StorageError("not_ready", "What the candidate saw has changed since that overview: run group:overview again, show what is new or different, and answer in the new file");
  }
  const suggested = groupMissingFacts(root, groupId, now).facts;

  mkdirSync(join(root, "work"), { recursive: true });
  const copy = mkdtempSync(join(root, "work", "answers-"));
  try {
    for (const folder of [["groups", groupId], ...vacancyIds.map((id) => ["vacancies", id]), ["profile"]]) {
      const from = join(root, ...folder);
      if (existsSync(from)) cpSync(from, join(copy, ...folder), { recursive: true, filter: (path) => basename(path) !== "history" });
    }
    save(copy, groupId, answers, now);
  } finally {
    rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
  }
  // The answers are right, but a file may be locked or the disk full: then the files are put back, so that the same
  // answers can be given again.
  const restore = keepFiles([
    ...["confirmation.json", "requirements.json"].map((name) => join(root, "groups", groupId, name)),
    ...vacancyIds.map((id) => join(root, "vacancies", id, "analysis.json")),
    ...["profile-changes.json", "profile.json"].map((name) => join(profileDir(root), name)),
  ]);
  let saved: ReturnType<typeof save>;
  try {
    saved = save(root, groupId, answers, now);
  } catch (error) {
    restore();
    throw error;
  }
  return {
    ...saved,
    not_recorded: suggested.filter(({ id }) => !answers.profile_questions.some((question) => question.id === id)).map(({ id }) => id),
  };
}
