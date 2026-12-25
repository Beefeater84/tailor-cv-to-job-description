// Changes of the candidate profile from the chat (#48): the candidate's answers, corrections and decisions. Pure: the
// storage reads, writes and keeps the history. Every changed unit gets the origin of the answer with its date.
import { ContractError, validateProfile } from "../contract/index.ts";
import type { CandidateProfile, Decision, Origin, ProfileQuestion, Skill } from "../contract/index.ts";
import { IdAllocator, slugify } from "./ids.ts";

/** candidate: the candidate gave the fact. agent_confirmed: the agent proposed it and the candidate confirmed it. */
export type AnswerOrigin = "candidate" | "agent_confirmed";

export type ProfileChange =
  /** Replaces the given fields of a unit; a list is replaced as a whole. */
  | { op: "set"; unit: string; fields: Record<string, unknown>; origin: AnswerOrigin }
  /** Adds a unit to a block. Fields that are left out are null; `id` is optional. */
  | { op: "add"; block: string; value: Record<string, unknown>; origin: AnswerOrigin }
  | { op: "remove"; unit: string; reason: string }
  /** Records a decision of the candidate (P-11). */
  | { op: "decide"; kind: Decision["kind"]; rule: string; subject: string; warning: string | null; refs: string[] | null };

/** A change as it was made, for the log. */
export interface AppliedChange {
  /** The day of the answer. */
  date: string;
  /** For "add" and "decide": with the id the unit got. */
  change: ProfileChange;
  /** The name of the unit, to find a unit without an id again in another version of the profile. */
  name: string | null;
  /** The old values of the changed fields with the old origin, or the whole removed unit; null for something new. */
  before: Record<string, unknown> | null;
}

type Unit = Record<string, unknown> & { origin: Origin | null };

interface Block {
  /** Prefix of the ids; null for a block without ids. */
  prefix: string | null;
  /** The field that names a unit. */
  name: string;
  fields: string[];
}

const BLOCKS: Record<string, Block> = {
  skills: { prefix: "skill", name: "name", fields: ["name", "kind", "evidence"] },
  achievements: {
    prefix: "ach",
    name: "result",
    fields: ["project", "result", "number", "number_context", "measure", "contribution", "own_part", "how", "ai_involved"],
  },
  jobs: { prefix: "job", name: "company", fields: ["company", "industry", "market_types", "roles", "projects"] },
  projects: { prefix: "prj", name: "name", fields: ["name", "kind", "context", "period", "result", "link"] },
  period_notes: { prefix: "note", name: "note", fields: ["period", "note"] },
  languages: { prefix: null, name: "name", fields: ["name", "level"] },
  "education/qualifications": { prefix: null, name: "title", fields: ["title", "institution", "year"] },
  "education/certifications": { prefix: null, name: "name", fields: ["name", "issuer", "year"] },
  hobbies: { prefix: null, name: "name", fields: ["name", "relevance"] },
};
const JOB_PROJECT: Block = { prefix: "prj", name: "name", fields: ["name", "context", "role", "period"] };
const SINGLE: Record<string, string[]> = {
  person: ["name", "title", "level"],
  search: ["target_roles", "apply_locations", "relocation", "region", "work_formats", "current_city", "time_zone"],
  contacts: ["phone", "email", "linkedin", "github"],
};

/** Blocks a unit can be added to, for messages. */
const BLOCK_NAMES = [...Object.keys(BLOCKS), "<job-id>/projects"];

/** The list that holds a block and its owner, to put null in place of an empty list. */
function listOf(profile: CandidateProfile, block: string): { holder: Record<string, unknown>; key: string } | null {
  const [first = "", second] = block.split("/");
  if (block in BLOCKS) {
    return first === "education"
      ? { holder: profile.education as unknown as Record<string, unknown>, key: second as string }
      : { holder: profile as unknown as Record<string, unknown>, key: first };
  }
  const job = second === "projects" ? profile.jobs?.find(({ id }) => id === first) : undefined;
  return job ? { holder: job as unknown as Record<string, unknown>, key: "projects" } : null;
}

interface Found {
  block: string;
  definition: Block | null;
  fields: string[];
  unit: Unit;
}

/** The unit of a reference: an id, "person", "search", "contacts", or a path such as "languages/0". */
function find(profile: CandidateProfile, ref: string): Found | null {
  const single = SINGLE[ref];
  if (single) return { block: ref, definition: null, fields: single, unit: profile[ref as "person"] as unknown as Unit };
  const blocks = [...Object.keys(BLOCKS), ...(profile.jobs ?? []).map(({ id }) => `${id}/projects`)];
  for (const block of blocks) {
    const definition = BLOCKS[block] ?? JOB_PROJECT;
    const at = listOf(profile, block);
    const units = (at?.holder[at.key] ?? []) as Unit[];
    const unit = units.find((entry, i) => (definition.prefix === null ? ref === `${block}/${i}` : entry.id === ref));
    if (unit) return { block, definition, fields: definition.fields, unit };
  }
  return null;
}

function allIds(profile: CandidateProfile): string[] {
  const ids: string[] = [];
  JSON.stringify(profile, (key, value: unknown) => {
    if (key === "id" && typeof value === "string") ids.push(value);
    return value;
  });
  return ids;
}

const answered = (kind: AnswerOrigin, date: string): Origin => ({ kind, source: null, quote: null, date });
const same = (a: unknown, b: unknown): boolean => typeof a === "string" && typeof b === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The object with every field present: a field that was not given is null. */
function complete(value: Record<string, unknown>, fields: string[], fail: (message: string) => void): Record<string, unknown> {
  for (const key of Object.keys(value)) if (key !== "id" && !fields.includes(key)) fail(`unknown field "${key}", use ${fields.join(", ")}`);
  return Object.fromEntries(fields.map((field) => [field, value[field] ?? null]));
}

/** Checks the outer shape of changes that come from a file. */
function shapeError(change: unknown): string | null {
  const { op, unit, fields, block, value, origin, reason, kind, rule, subject, warning, refs } = (change ?? {}) as Record<string, unknown>;
  const object = (entry: unknown): boolean => entry !== null && typeof entry === "object" && !Array.isArray(entry);
  const text = (entry: unknown): boolean => typeof entry === "string" && entry.trim() !== "";
  const from = origin === "candidate" || origin === "agent_confirmed" ? null : `origin must be "candidate" or "agent_confirmed"`;
  if (op === "set") return !text(unit) || !object(fields) || Object.keys(fields as object).length === 0 ? "needs unit and fields" : from;
  if (op === "add") return !text(block) || !object(value) ? "needs block and value" : from;
  if (op === "remove") return text(unit) && text(reason) ? null : "needs unit and reason";
  if (op === "decide") {
    if ((kind !== "confirmation" && kind !== "override") || !text(rule) || !text(subject)) return "needs kind (confirmation or override), rule and subject";
    if (kind === "override" && !text(warning)) return "an override needs the warning the candidate was given";
    return refs === undefined || refs === null || Array.isArray(refs) ? null : "refs must be a list or null";
  }
  return "op must be set, add, remove or decide";
}

/** GEN-12: a skill needs work behind it, or the candidate's recorded decision to keep it without (GEN-10). */
export function isBacked(skill: Pick<Skill, "id" | "evidence">, profile: CandidateProfile): boolean {
  return Boolean(skill.evidence?.length) || (profile.decisions ?? []).some(({ kind, rule, refs }) => kind === "confirmation" && rule === "GEN-12" && refs?.includes(skill.id));
}

export interface ChangedProfile {
  profile: CandidateProfile;
  applied: AppliedChange[];
}

/**
 * Applies changes in order and validates the result. Throws ContractError with every violation; nothing is applied then.
 * `replay`: changes accepted before come one by one, so a decision may follow the skill it is about.
 * References are ids or paths of the profile as it was before the changes, or ids given by an earlier "add".
 */
export function changeProfile(before: CandidateProfile, changes: ProfileChange[], date: string, { replay = false } = {}): ChangedProfile {
  const contract = "Changes of the profile";
  if (!Array.isArray(changes) || changes.length === 0) throw new ContractError(contract, ["/: must be a list with at least one change"]);
  const wrong = changes.flatMap((change, i) => shapeError(change) ? [`/${i}: ${shapeError(change)}`] : []);
  if (wrong.length > 0) throw new ContractError(contract, wrong);

  const profile = structuredClone(before);
  const violations: string[] = [];
  const applied: AppliedChange[] = [];
  // Paths count in the profile before the changes, so they are resolved before anything moves.
  const targets = changes.map((change) => (change.op === "set" || change.op === "remove" ? find(profile, change.unit) : null));
  const setBefore = new Set<string>();
  changes.forEach((change, i) => {
    if (change.op === "remove" && changes.some((other, j) => j !== i && "unit" in other && other.unit === change.unit)) {
      violations.push(`/${i}: "${change.unit}" is removed and changed in one list: keep one of the two`);
    }
    if (change.op === "set") {
      for (const field of Object.keys(change.fields)) {
        const key = `${change.unit}/${field}`;
        if (setBefore.has(key)) violations.push(`/${i}: "${field}" of "${change.unit}" is set twice`);
        setBefore.add(key);
      }
    }
  });
  if (violations.length > 0) throw new ContractError(contract, violations);
  changes.forEach((change, i) => {
    const entry = applyOne(profile, change, date, targets[i] ?? null, (message) => void violations.push(`/${i}: ${message}`));
    if (entry) applied.push(entry);
  });
  // A unit that went with its job took the change along.
  changes.forEach((change, i) => {
    const target = targets[i];
    const at = change.op === "set" && target?.definition ? listOf(profile, target.block) : null;
    if (change.op === "set" && target?.definition && !((at?.holder[at.key] ?? []) as Unit[]).includes(target.unit)) {
      violations.push(`/${i}: "${change.unit}" is removed by another change of the list`);
    }
  });
  if (!replay) {
    for (const { change } of applied) {
      const id = change.op === "add" && change.block === "skills" ? change.value.id : change.op === "set" && "evidence" in change.fields ? change.unit : null;
      const skill = profile.skills?.find((entry) => entry.id === id);
      if (skill && !isBacked(skill, profile)) {
        violations.push(`/: "${skill.name}" has no evidence: name the job or project, or add a decision of kind "confirmation" for GEN-12 with "${skill.id}" in refs`);
      }
    }
  }
  if (violations.length > 0) throw new ContractError(contract, violations);
  return { profile: validateProfile(profile), applied };
}

function applyOne(
  profile: CandidateProfile,
  change: ProfileChange,
  date: string,
  target: Found | null,
  fail: (message: string) => void,
): AppliedChange | null {
  if (change.op === "decide") {
    const { kind, rule, subject, warning, refs } = change;
    const id = new IdAllocator(allIds(profile)).next("dec", slugify(`${rule} ${subject}`));
    profile.decisions = [...(profile.decisions ?? []), { id, date, kind, rule, subject, warning: warning ?? null, refs: refs ?? null }];
    return { date, change, name: id, before: null };
  }
  if (change.op === "add") return addUnit(profile, change, date, fail);

  const found = target ?? find(profile, change.unit);
  if (!found) {
    fail(`the profile has no unit "${change.unit}"`);
    return null;
  }
  const name = found.definition ? String(found.unit[found.definition.name]) : null;
  if (change.op === "remove") {
    const at = found.definition ? listOf(profile, found.block) : null;
    if (!at) {
      fail(`"${change.unit}" cannot be removed, set its fields to null`);
      return null;
    }
    const left = (at.holder[at.key] as Unit[]).filter((unit) => unit !== found.unit);
    at.holder[at.key] = left.length > 0 ? left : null;
    return { date, change, name, before: structuredClone(found.unit) };
  }
  const allowed = found.block === "jobs" ? found.fields.filter((field) => field !== "projects") : found.fields;
  for (const field of Object.keys(change.fields)) {
    if (!allowed.includes(field)) fail(`"${change.unit}" has no field "${field}" to set, use ${allowed.join(", ")}`);
  }
  const old = Object.fromEntries([...Object.keys(change.fields), "origin"].map((field) => [field, structuredClone(found.unit[field])]));
  Object.assign(found.unit, structuredClone(change.fields), { origin: answered(change.origin, date) });
  return { date, change, name, before: old };
}

function addUnit(
  profile: CandidateProfile,
  change: Extract<ProfileChange, { op: "add" }>,
  date: string,
  fail: (message: string) => void,
): AppliedChange | null {
  const at = listOf(profile, change.block);
  if (!at) {
    fail(`unknown block "${change.block}", use ${BLOCK_NAMES.join(", ")}`);
    return null;
  }
  const { prefix, name, fields } = BLOCKS[change.block] ?? JOB_PROJECT;
  const origin = answered(change.origin, date);
  const ids = new IdAllocator(allIds(profile));
  const idOf = (given: unknown, kind: string, text: unknown): string => {
    if (given === undefined || given === null) return ids.next(kind, slugify(String(text ?? "")));
    if (allIds(profile).includes(String(given))) fail(`the id "${String(given)}" is taken: set the unit instead`);
    return String(given);
  };
  const value = complete(change.value, fields, fail);
  const units = (at.holder[at.key] ?? []) as Unit[];
  if (!["achievements", "period_notes", "jobs"].includes(change.block) && units.some((unit) => same(unit[name], value[name]))) {
    fail(`"${String(value[name])}" is already in ${change.block}: set the unit instead`);
  }
  if (change.block === "jobs") {
    const roles = Array.isArray(value.roles) ? (value.roles as Record<string, unknown>[]) : [];
    value.roles = roles.map((role) => complete(role, ["title", "period", "description", "duties"], fail));
    // A job without named projects has one implicit project, so that its achievements have a link (ADR 30).
    const projects = Array.isArray(value.projects) ? (value.projects as Record<string, unknown>[]) : [{ name: `Work at ${String(value.company)}` }];
    value.projects = projects.map((project) => ({
      id: idOf(project.id, "prj", project.name),
      ...complete(project, JOB_PROJECT.fields, fail),
      origin,
    }));
  }
  const id = prefix === null ? {} : { id: idOf(change.value.id, prefix, value[name]) };
  const unit = { ...id, ...structuredClone(value), origin } as unknown as Unit;
  at.holder[at.key] = [...units, unit];
  return { date, change: { ...change, value: { ...id, ...value } }, name: String(value[name]), before: null };
}

/**
 * Makes logged changes again on a profile that was read anew from a source: the candidate's answers win over it. A change
 * that no longer fits (its job is gone) is left out and returned in `lost`.
 */
export function replayChanges(profile: CandidateProfile, log: AppliedChange[]): ChangedProfile & { lost: { change: AppliedChange; reason: string }[] } {
  let current = profile;
  const applied: AppliedChange[] = [];
  const lost: { change: AppliedChange; reason: string }[] = [];
  for (const entry of log) {
    try {
      const next = changeProfile(current, [adapted(current, entry)], entry.date, { replay: true });
      current = next.profile;
      applied.push(...next.applied);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      lost.push({ change: entry, reason: error.message.split("\n").slice(1).join(" ") || error.message });
    }
  }
  return { profile: current, applied, lost };
}

/** The name of a unit. A new reading makes ids anew from the first words, so only the name shows that an id means the same. */
function nameOf(found: Found): string | null {
  return found.definition ? String(found.unit[found.definition.name]) : null;
}

/** The change for this profile: a unit without an id is found by its name, and an added unit the source now has is set. */
function adapted(profile: CandidateProfile, { change, name }: AppliedChange): ProfileChange {
  const refByName = (block: string): string | null => {
    const at = listOf(profile, block);
    const { name: key, prefix } = BLOCKS[block] ?? JOB_PROJECT;
    const units = (at?.holder[at.key] ?? []) as Unit[];
    const i = units.findIndex((unit) => same(unit[key], name));
    return i < 0 ? null : prefix === null ? `${block}/${i}` : String(units[i]?.id);
  };
  if (change.op === "add") {
    const taken = typeof change.value.id === "string" ? find(profile, change.value.id) : null;
    if (taken && !same(nameOf(taken), name)) throw new Error(`the id "${String(change.value.id)}" is now "${nameOf(taken)}"`);
    const byId = taken ? String(change.value.id) : null;
    const known = byId ?? (["achievements", "period_notes"].includes(change.block) ? null : refByName(change.block));
    if (known === null) return change;
    const fields = Object.fromEntries(
      Object.entries(change.value).filter(([key, value]) => key !== "id" && value !== null && !(change.block === "jobs" && key === "projects")),
    );
    return { op: "set", unit: known, fields, origin: change.origin };
  }
  if ((change.op === "set" || change.op === "remove") && change.unit.includes("/")) {
    return { ...change, unit: refByName(change.unit.replace(/\/\d+$/, "")) ?? `${change.unit} (${name})` };
  }
  if (change.op === "set" || change.op === "remove") {
    const found = find(profile, change.unit);
    if (found?.definition && !same(nameOf(found), name)) throw new Error(`the id "${change.unit}" is now "${nameOf(found)}"`);
  }
  return change;
}

/** What the candidate gave or confirmed in a profile, one line each: what replacing the profile would lose. */
export function candidateAnswers(profile: CandidateProfile): string[] {
  const found: string[] = [];
  const add = (name: string, origin: Origin | null | undefined): void => {
    if (origin && origin.kind !== "source_cv") found.push(`${name} (${origin.kind === "candidate" ? "given" : "confirmed"} on ${origin.date})`);
  };
  for (const key of Object.keys(SINGLE)) add(key, (profile[key as "person"] as unknown as Unit).origin);
  for (const block of [...Object.keys(BLOCKS), ...(profile.jobs ?? []).map(({ id }) => `${id}/projects`)]) {
    const at = listOf(profile, block);
    const { name } = BLOCKS[block] ?? JOB_PROJECT;
    for (const unit of (at?.holder[at.key] ?? []) as Unit[]) add(`${block}: ${String(unit[name])}`, unit.origin);
  }
  for (const { rule, subject, date } of profile.decisions ?? []) found.push(`decision about ${rule}: ${subject} (${date})`);
  return found;
}

/**
 * Whether a question of the group must be asked again: the answer had changed the profile, and a restore or a new
 * reading took the change out. `earlier`: the logs of all versions; `log`: the one of the current profile. An answer
 * that changed nothing ("I have no GitHub") stays an answer.
 */
export function answerIsLost(
  { unit, field, decision, date }: Pick<ProfileQuestion, "unit" | "field" | "decision" | "date">,
  profile: CandidateProfile,
  { earlier, log }: { earlier: AppliedChange[]; log: AppliedChange[] },
): boolean {
  if (decision !== "answered") return false;
  if (unit !== null) {
    const value = find(profile, unit)?.unit[field] ?? null;
    const gave = ({ change }: AppliedChange): boolean => change.op === "set" && change.unit === unit && (change.fields[field] ?? null) !== null;
    const tookOut = log.some(({ change }) => change.op === "set" && change.unit === unit && change.fields[field] === null);
    return value === null && !tookOut && earlier.some(gave);
  }
  return earlier.some(({ change, name, date: day }) => {
    if (change.op !== "add" || day !== date) return false;
    const block = change.block.endsWith("/projects") ? "projects" : change.block.split("/")[0];
    if (block !== field) return false;
    const at = listOf(profile, change.block);
    const { name: key } = BLOCKS[change.block] ?? JOB_PROJECT;
    // By the id too: a later correction may have changed the name.
    const there = ((at?.holder[at.key] ?? []) as Unit[]).some((entry) => same(entry[key], name) || (entry.id !== undefined && entry.id === change.value.id));
    return !there && !log.some((entry) => entry.change.op === "remove" && same(entry.name, name));
  });
}

const show = (value: unknown): string => (value === null || value === undefined ? "nothing" : JSON.stringify(value));

/** A change of the profile in one line, with the values before. */
export function describeChange({ change, name, before }: AppliedChange): string {
  if (change.op === "add") return `added to ${change.block}: ${name}`;
  if (change.op === "remove") return `taken out: ${name} (${change.reason})`;
  if (change.op === "decide") return `recorded ${change.kind} about ${change.rule}: ${change.subject}`;
  const fields = Object.entries(change.fields).map(([field, value]) => `${field}: ${show(before?.[field])} -> ${show(value)}`);
  return `${name ?? change.unit}: ${fields.join("; ")}`;
}

/** Every text in a value, in order. */
function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(textsIn) : [];
}

/** Numbers as they are written. A digit inside a name ("S3") is none. */
const numbersIn = (value: unknown): string[] =>
  textsIn(value).flatMap((text) => text.match(/\d+(?:[.,\u00a0 ]\d{3})+|\d{2,}(?:[.,]\d+)?|\d[.,]\d+|(?<![\p{L}\d])\d(?!\d)/gu) ?? []);

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A unit with the texts that can repeat a result, and the job project or side project it belongs to. */
interface Said {
  ref: string;
  texts: string[];
  projects: string[];
}

/**
 * Places that still say what a correction took back: an index CV often says one result twice, and a CV with the old
 * and the new number contradicts itself. One line each, for the agent to check. A single digit is common, so it is
 * looked for only in the unit itself, its project and its job.
 */
export function oldNumbersLeft(profile: CandidateProfile, applied: AppliedChange[]): string[] {
  const units: Said[] = [
    ...(profile.achievements ?? []).map(({ id, project, result, number, number_context, measure, own_part, how }) => ({
      ref: id,
      texts: textsIn([result, number, number_context, measure, own_part, how]),
      projects: [project],
    })),
    ...(profile.jobs ?? []).flatMap(({ id, roles, projects }) => [
      { ref: id, texts: textsIn(roles.map(({ title, description, duties }) => [title, description, duties])), projects: projects.map((project) => project.id) },
      ...projects.map((project) => ({ ref: project.id, texts: textsIn([project.name, project.context]), projects: [project.id] })),
    ]),
    ...(profile.projects ?? []).map(({ id, name, context, result }) => ({ ref: id, texts: textsIn([name, context, result]), projects: [id] })),
  ];
  const found = new Set<string>();
  for (const { change, before } of applied) {
    if ((change.op !== "set" && change.op !== "remove") || !before) continue;
    const result = typeof before.result === "string" ? plain(before.result) : "";
    const same = result !== "" && (change.op === "remove" || plain(String(change.fields.result ?? "")) !== result);
    for (const { ref, texts } of units) {
      if (same && ref !== change.unit && texts.some((text) => ` ${plain(text)} `.includes(` ${result} `))) {
        found.add(`${ref} still says "${String(before.result)}", which the change of ${change.unit} took back`);
      }
    }
    if (change.op !== "set") continue;
    // The dates of periods and roles are no results.
    const old = Object.entries(before).filter(([field]) => !["origin", "period", "roles"].includes(field)).map(([, value]) => value);
    const now = numbersIn(change.fields);
    const own = units.find(({ ref }) => ref === change.unit);
    for (const number of new Set(numbersIn(old))) {
      if (now.includes(number)) continue;
      for (const { ref, texts, projects } of units) {
        const near = projects.some((id) => own?.projects.includes(id));
        if ((number.length > 1 || near) && numbersIn(texts).includes(number)) {
          found.add(ref === change.unit ? `${ref} still says ${number} in another field` : `${ref} still says ${number}, which the change of ${change.unit} replaced`);
        }
      }
    }
    // A number given for the first time takes nothing out, but the result may say another one.
    const entry = profile.achievements?.find(({ id }) => id === change.unit);
    const [inResult, given] = [numbersIn(entry?.result), numbersIn(change.fields.number)];
    if (inResult.length > 0 && given.length > 0 && !given.some((number) => inResult.includes(number))) {
      found.add(`${change.unit} has the number "${String(change.fields.number)}", but its result says "${entry?.result}"`);
    }
  }
  return [...found];
}
