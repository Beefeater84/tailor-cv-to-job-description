// Hashes of the inputs of each file. A hash covers only the part of the input the file depends on, so a rename, a new
// date or a plain confirmation makes nothing stale.
import { createHash } from "node:crypto";
import type {
  CandidateProfile,
  GroupMatch,
  GroupRequirements,
  Input,
  InputKind,
  Vacancy,
  VacancyAnalysis,
} from "../contract/index.ts";
import { StorageError, readUnlessBroken } from "./files.ts";
import { readAnalysis, readMatch, readProfile, readRequirements, readVacancy, requireGroup } from "./read.ts";

/** The files built from hashed inputs. `id` is the vacancy for analysis and the group for the others. */
export type Step = "analysis" | "requirements" | "match" | "confirmation" | "cv";

/** The value as JSON with sorted keys; keys in `skip` are left out at every level. */
function canonical(value: unknown, skip: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => canonical(item, skip));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !skip.has(key))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, child]) => [key, canonical(child, skip)]),
  );
}

/** SHA-256 of a JSON value; the order of keys and the keys in `skip` do not matter. */
export function hashOf(value: unknown, skip: string[] = []): string {
  return createHash("sha256").update(JSON.stringify(canonical(value, new Set(skip)))).digest("hex");
}

const SERVICE = ["schema_version", "created_at", "usage", "inputs"];

/** The text of the vacancy; not when it was fetched. */
export function vacancyHash(vacancy: Vacancy): string {
  return hashOf(vacancy, ["fetched_at"]);
}

/** The reading of the vacancy; not the company (only the cover letter uses it) and not who confirmed what. */
function analysisHash(analysis: VacancyAnalysis): string {
  return hashOf(analysis, [...SERVICE, "company", "review", "origin", "priority_source"]);
}

/** What the vacancy asks for, not how the candidate weighed it: an answer changes no hash of the confirmation. */
function readingHash(analysis: VacancyAnalysis): string {
  return hashOf(analysis.requirements.map(({ id, text, kind, quote }) => ({ id, text, kind, quote })));
}

/** Members in a fixed order: the order in which vacancies were added or a model listed them means nothing. */
function sortedMembers(members: GroupRequirements["requirements"][number]["members"]): string[] {
  return members.map((m) => `${m.vacancy_id}/${m.requirement_id}`).sort();
}

/** For the match: which requirements there are, not their counts. For the CV: everything. */
function requirementsHash(file: GroupRequirements, step: Step): string {
  if (step !== "match") return hashOf(file, SERVICE);
  return hashOf(
    file.requirements
      .map(({ id, text, kind, members }) => ({ id, text, kind, members: sortedMembers(members) }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  );
}

function matchHash(file: GroupMatch): string {
  const matches = file.matches.map((match) => ({ ...match, units: match.units && [...match.units].sort() }));
  return hashOf(matches, ["question"]);
}

/** For the match: the facts. For the CV: also the recorded decisions (P-11), which allow or forbid a text. */
function profileHash(profile: CandidateProfile, step: Step): string {
  const facts: Partial<CandidateProfile> = { ...profile };
  delete facts.meta;
  if (step === "match") delete facts.decisions;
  return hashOf(facts);
}

/** An input as it is now; `sha256` is null when its file is missing or broken. */
export interface CurrentInput extends Omit<Input, "sha256"> {
  sha256: string | null;
}

/** The inputs of a step as they are now, whether or not the step can run. */
export function currentInputs(root: string, step: Step, id: string): CurrentInput[] {
  const input = (kind: InputKind, sha256: string | null, vacancyId: string | null = null): CurrentInput => ({
    kind,
    vacancy_id: vacancyId,
    sha256,
  });
  // A broken file has no hash: what is built from it is stale, and the file can be repaired.
  const hash = <T>(read: () => T | null, of: (value: T) => string): string | null => {
    const value = readUnlessBroken(read);
    return value === null ? null : of(value);
  };
  const vacancy = (vacancyId: string): CurrentInput => input("vacancy", hash(() => readVacancy(root, vacancyId), vacancyHash), vacancyId);
  if (step === "analysis") return [vacancy(id)];

  const vacancyIds = requireGroup(root, id).vacancy_ids ?? [];
  const group = input("group", vacancyIds.length > 0 ? hashOf([...vacancyIds].sort()) : null);
  if (step === "confirmation") {
    return [group, ...vacancyIds.map((v) => input("analysis", hash(() => readAnalysis(root, v), readingHash), v))];
  }
  if (step === "requirements") {
    return [group, ...vacancyIds.map((v) => input("analysis", hash(() => readAnalysis(root, v), analysisHash), v))];
  }
  const requirements = input("requirements", hash(() => readRequirements(root, id), (file) => requirementsHash(file, step)));
  const profile = input("profile", hash(() => readProfile(root), (file) => profileHash(file, step)));
  if (step === "match") return [requirements, profile];
  return [group, requirements, input("match", hash(() => readMatch(root, id), matchHash)), profile];
}

function nameOf({ kind, vacancy_id }: Pick<Input, "kind" | "vacancy_id">): string {
  if (kind === "group") return "the list of vacancies of the group";
  if (kind === "profile") return "the candidate profile";
  if (kind === "vacancy") return `vacancy "${vacancy_id}"`;
  if (kind === "analysis") return `the analysis of "${vacancy_id}"`;
  return `${kind}.json`;
}

/**
 * The inputs of a step, all present. Take them when the input of a step is prepared and give them back as
 * `expectedInputs` when its result is saved: a change in between is then an error, not a wrong hash.
 */
export function stepInputs(root: string, step: Step, id: string): Input[] {
  const inputs = currentInputs(root, step, id);
  const missing = inputs.filter(({ sha256 }) => sha256 === null);
  if (missing.length > 0) throw new StorageError("not_ready", `Missing or broken for ${step}: ${missing.map(nameOf).join(", ")}`);
  return inputs as Input[];
}

/** What differs between the recorded inputs and the current ones, in words. Empty when nothing changed. */
export function inputChanges(recorded: Input[], current: CurrentInput[]): string[] {
  const key = ({ kind, vacancy_id }: Pick<Input, "kind" | "vacancy_id">): string => `${kind}/${vacancy_id ?? ""}`;
  const before = new Map(recorded.map((entry) => [key(entry), entry.sha256]));
  const now = new Set(current.map(key));
  return [
    ...current.flatMap((entry) => {
      const old = before.get(key(entry));
      if (old === undefined) return [`${nameOf(entry)} is new`];
      if (entry.sha256 === null) return [`${nameOf(entry)} is missing or broken`];
      return old === entry.sha256 ? [] : [`${nameOf(entry)} changed`];
    }),
    ...recorded.filter((entry) => !now.has(key(entry))).map((entry) => `${nameOf(entry)} was removed`),
  ];
}
