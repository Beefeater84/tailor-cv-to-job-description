// The candidate profile in its folder: `profile.json`, the log of the changes from the chat, and the earlier versions.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ContractError, validateProfile } from "../contract/index.ts";
import type { CandidateProfile, ProfileQuestion } from "../contract/index.ts";
import { answerIsLost, candidateAnswers, changeProfile, replayChanges } from "../profile/changes.ts";
import type { AppliedChange, ChangedProfile, ProfileChange } from "../profile/changes.ts";
import { StorageError, readJson, readUnlessBroken, writeJsonTogether } from "./files.ts";

/** The log of the changes from the chat. It keeps the old values and origins, which the profile has no place for. */
export interface ProfileLog {
  schema_version: "1.0";
  changes: AppliedChange[];
}

const PROFILE = "profile.json";
const LOG = "profile-changes.json";
const FILES = ["coverage.json", LOG, PROFILE];

export function profileDir(root: string): string {
  return join(root, "profile");
}

function checkLog(value: unknown): ProfileLog {
  const changes = (value as Partial<ProfileLog> | null)?.changes;
  if (!Array.isArray(changes) || !changes.every((entry) => typeof entry?.date === "string" && typeof entry.change?.op === "string")) {
    throw new ContractError("Log of the profile", ["/changes: must be the list this module wrote"]);
  }
  return value as ProfileLog;
}

/** The logged changes of the profile in this folder, oldest first. */
export function readProfileLog(dir: string): AppliedChange[] {
  return readJson(join(dir, LOG), checkLog)?.changes ?? [];
}

/** Copies the current files to `history/<time>/` and returns that name; null when there is no profile. */
export function archiveProfile(dir: string, now: Date = new Date()): string | null {
  if (!existsSync(join(dir, PROFILE))) return null;
  const time = now.toISOString().replace(/[:.]/g, "-");
  let name = time;
  for (let n = 2; existsSync(join(dir, "history", name)); n++) name = `${time}-${n}`;
  const target = join(dir, "history", name);
  mkdirSync(target, { recursive: true });
  for (const file of FILES) {
    if (existsSync(join(dir, file)) && statSync(join(dir, file)).isFile()) copyFileSync(join(dir, file), join(target, file));
  }
  return name;
}

/** Names of the earlier versions, newest first. */
export function listProfileHistory(dir: string): string[] {
  const history = join(dir, "history");
  if (!existsSync(history)) return [];
  return readdirSync(history).filter((name) => existsSync(join(history, name, PROFILE))).sort().reverse();
}

/** The questions whose answers are still in effect; the others were undone by a restore or a new reading. */
export function questionsInEffect<T extends ProfileQuestion>(root: string, questions: T[]): T[] {
  const dir = profileDir(root);
  const profile = readJson(join(dir, PROFILE), validateProfile);
  if (!profile || questions.length === 0) return questions;
  const log = readProfileLog(dir);
  const earlier = listProfileHistory(dir).flatMap((name) => readUnlessBroken(() => readProfileLog(join(dir, "history", name))) ?? []);
  return questions.filter((question) => !answerIsLost(question, profile, { earlier, log }));
}

export interface ProfileOptions {
  now?: Date;
  /** Only checks: writes nothing. */
  check?: boolean;
}

/**
 * Writes the candidate's answers, corrections and decisions into the profile. The version before goes to the history.
 * For the answers of a group, record the questions first (`recordProfileQuestions`): `answerGroup` does it in order.
 */
export function updateProfile(root: string, changes: ProfileChange[], { now = new Date(), check = false }: ProfileOptions = {}): ChangedProfile {
  const dir = profileDir(root);
  const before = readJson(join(dir, PROFILE), validateProfile);
  if (!before) throw new StorageError("not_ready", "There is no candidate profile yet: read a CV first");
  const log = readProfileLog(dir);
  const { profile, applied } = changeProfile(before, changes, now.toISOString().slice(0, 10));
  profile.meta.updated_at = now.toISOString();
  if (check) return { profile, applied };
  archiveProfile(dir, now);
  // The log first: an interruption leaves a logged change that is not made, which the history shows, never a lost one.
  writeJsonTogether([
    { path: join(dir, LOG), value: { schema_version: "1.0", changes: [...log, ...applied] } satisfies ProfileLog },
    { path: join(dir, PROFILE), value: profile },
  ]);
  return { profile, applied };
}

/** Brings an earlier version back. The current one goes to the history first, so this can be undone too. */
export function restoreProfile(dir: string, name: string, now: Date = new Date()): CandidateProfile {
  if (!listProfileHistory(dir).includes(name)) throw new StorageError("not_found", `The history of the profile has no version "${name}"`);
  const from = join(dir, "history", name);
  const profile = readJson(join(from, PROFILE), validateProfile) as CandidateProfile;
  const files = FILES.filter((file) => existsSync(join(from, file))).map((file) => ({
    path: join(dir, file),
    value: JSON.parse(readFileSync(join(from, file), "utf8")) as unknown,
  }));
  archiveProfile(dir, now);
  writeJsonTogether(files);
  for (const file of FILES) if (!existsSync(join(from, file))) rmSync(join(dir, file), { force: true });
  return profile;
}

export interface ReplacedProfile {
  /** The version that was replaced, in the history; null when there was none. */
  archived: string | null;
  /** Answers of the candidate that are not in the new profile. null: the old file could not be read. */
  lost: string[] | null;
  /** Number of answers that were made again on the new profile. */
  kept: number;
}

/** The answers of the candidate in a profile, with what they took out of it. */
function answersOf(profile: CandidateProfile, log: AppliedChange[]): string[] {
  const removed = log.flatMap(({ change, name, date }) => (change.op === "remove" ? [`taken out: ${name} (${change.reason}, ${date})`] : []));
  return [...candidateAnswers(profile), ...removed];
}

/** The answers of the candidate in the profile of a folder: null when the files cannot be read, [] when there are none. */
export function answersIn(dir: string): string[] | null {
  return readUnlessBroken(() => {
    const profile = readJson(join(dir, PROFILE), validateProfile);
    return profile ? answersOf(profile, readProfileLog(dir)) : [];
  });
}

/**
 * Writes a profile read from a source CV over the one in the folder, which goes to the history. `keepAnswers` makes the
 * logged changes of the candidate again on the new profile: a correction wins over the source.
 */
export function replaceProfile(
  dir: string,
  { profile, coverage }: { profile: CandidateProfile; coverage: unknown },
  options: { keepAnswers?: boolean; now?: Date; beforeWrite?: () => void } = {},
): ReplacedProfile {
  const before = answersIn(dir);
  const replayed = options.keepAnswers ? replayChanges(profile, readProfileLog(dir)) : null;
  const next = replayed?.profile ?? profile;
  options.beforeWrite?.();
  const archived = archiveProfile(dir, options.now);
  // The profile comes last: it is never there without its report.
  writeJsonTogether(
    [
      { path: join(dir, "coverage.json"), value: coverage },
      ...(replayed && replayed.applied.length > 0
        ? [{ path: join(dir, LOG), value: { schema_version: "1.0", changes: replayed.applied } satisfies ProfileLog }]
        : []),
      { path: join(dir, PROFILE), value: next },
    ],
    options.beforeWrite,
  );
  if (!replayed || replayed.applied.length === 0) rmSync(join(dir, LOG), { force: true });
  const now = answersOf(next, replayed?.applied ?? []);
  return {
    archived,
    lost: before && [
      ...before.filter((answer) => !now.includes(answer)),
      ...(replayed?.lost ?? []).map(({ change, reason }) => `cannot be made again: ${change.change.op} ${change.name ?? ""}: ${reason}`),
    ],
    kept: replayed?.applied.length ?? 0,
  };
}
