// Vacancies of `data/vacancies/`: the frozen copy, the analysis and the candidate's answers about it.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { ContractError, WRITER_VERSION, validateAnalysis, validateDraft, validateVacancy } from "../contract/index.ts";
import type {
  Fact,
  FactOrigin,
  Input,
  MarketType,
  Priority,
  ReviewDecision,
  ReviewEntry,
  ReviewValue,
  Usage,
  Vacancy,
  VacancyAnalysis,
} from "../contract/index.ts";
import { StorageError, listIds, slug, vacancyDir, writeJson } from "./files.ts";
import { inputChanges, stepInputs, vacancyHash } from "./inputs.ts";
import { readAnalysis, requireVacancy } from "./read.ts";

/** Options of every function that writes the result of a step. */
export interface SaveOptions {
  /** Defaults to the current time. */
  now?: Date;
  /** Token use, when the agent reports it. */
  usage?: Usage | null;
  /** The inputs the result was made from, taken with `stepInputs`. Saving fails when they changed since. */
  expectedInputs?: Input[];
}

/** The inputs to record for a step, after comparing them with the expected ones. */
export function inputsToRecord(root: string, step: Parameters<typeof stepInputs>[1], id: string, options: SaveOptions): Input[] {
  const inputs = stepInputs(root, step, id);
  const changes = options.expectedInputs ? inputChanges(options.expectedInputs, inputs) : [];
  if (changes.length > 0) {
    throw new StorageError("not_ready", `The inputs changed while the step ran, run it again: ${changes.join("; ")}`);
  }
  return inputs;
}

export interface AddedVacancy {
  id: string;
  /** replaced: the same source_url with other content; the results built from the old copy are now stale. */
  status: "added" | "unchanged" | "replaced";
}

/**
 * Copies a vacancy (the parsed `vacancy.json` of the vacancy reader) into the storage. `source_url` identifies it:
 * the same URL gives the same id. A copy that differs only in `fetched_at` is not replaced.
 */
export function addVacancy(root: string, value: unknown): AddedVacancy {
  const vacancy = validateVacancy(value);
  const url = new URL(vacancy.source_url).href;
  const suffix = createHash("sha256").update(url).digest("hex").slice(0, 10);
  for (const id of listIds(root, "vacancies")) {
    if (!id.endsWith(suffix)) continue;
    const known = requireVacancy(root, id);
    if (new URL(known.source_url).href !== url) continue;
    if (vacancyHash(known) === vacancyHash(vacancy)) return { id, status: "unchanged" };
    writeJson(join(vacancyDir(root, id), "vacancy.json"), vacancy);
    return { id, status: "replaced" };
  }
  const name = slug([vacancy.company ?? vacancy.site, vacancy.title ?? ""].join(" "), 60);
  const id = name ? `${name}-${suffix}` : suffix;
  writeJson(join(vacancyDir(root, id), "vacancy.json"), vacancy);
  return { id, status: "added" };
}

/** Ids of all saved vacancies. */
export function listVacancies(root: string): string[] {
  return listIds(root, "vacancies");
}

/** One question about a vacancy that the candidate has not answered. */
export interface OpenVacancyItem {
  item: string;
  /** missing: there is no value. proposal: the agent proposes `value`. extraction: the text came from the LLM fallback. */
  reason: "missing" | "proposal" | "extraction";
  value: ReviewValue;
  /** false: the candidate may skip it, and the value stays null. */
  required: boolean;
}

const FACTS = ["seniority", "company_context", "industry", "market_types"] as const;

/** What the candidate must still answer about a vacancy (ADR 34, "One confirmation"). */
export function openVacancyItems(vacancy: Vacancy, analysis: VacancyAnalysis): OpenVacancyItem[] {
  const answered = new Set((analysis.review ?? []).map(({ item }) => item));
  const open: OpenVacancyItem[] = [];
  if (vacancy.extracted_by === "llm" && !answered.has("extraction")) {
    open.push({ item: "extraction", reason: "extraction", value: null, required: true });
  }
  if (!analysis.title) open.push({ item: "title", reason: "missing", value: null, required: true });
  for (const item of ["company", ...FACTS] as const) {
    const fact = analysis[item];
    if (fact?.origin.kind === "proposal") open.push({ item, reason: "proposal", value: fact.value, required: false });
    else if (!fact && !answered.has(item)) open.push({ item, reason: "missing", value: null, required: false });
  }
  for (const { id, text, origin } of analysis.problems ?? []) {
    if (origin.kind === "proposal") open.push({ item: `problems/${id}`, reason: "proposal", value: text, required: false });
  }
  return open;
}

/** The value an item has now; undefined when the analysis has no such item. */
function valueOf(analysis: VacancyAnalysis, item: string): ReviewValue | undefined {
  const [list, id] = item.split("/");
  if (list === "requirements") return analysis.requirements.find((r) => r.id === id)?.priority;
  if (list === "problems") return analysis.problems?.find((p) => p.id === id)?.text;
  if (item === "extraction") return null;
  if (item === "technical_role" || item === "ai_role") return analysis[item];
  if (item === "title" || item === "company" || FACTS.some((fact) => fact === item)) {
    return analysis[item as "title" | (typeof FACTS)[number]]?.value ?? null;
  }
  return undefined;
}

function answeredFact<T extends string | MarketType[]>(entry: ReviewEntry, current: Fact<T> | null): Fact<T> | null {
  if (entry.decision === "skipped") return null;
  const value = entry.value as T;
  if (entry.decision === "corrected") return { value, origin: { kind: "candidate", quote: null, date: entry.date } };
  const same = JSON.stringify(current?.value) === JSON.stringify(value);
  if (current && same && current.origin.kind === "vacancy") return current;
  const origin: FactOrigin = { kind: "agent_confirmed", quote: same ? (current?.origin.quote ?? null) : null, date: entry.date };
  return { value, origin };
}

/** The analysis with the candidate's answers applied. An answer always wins over the model's reading. */
function applyReview(analysis: VacancyAnalysis, review: ReviewEntry[]): VacancyAnalysis {
  const result: VacancyAnalysis = { ...analysis, review: review.length > 0 ? review : null };
  for (const entry of review) {
    const [list, id] = entry.item.split("/");
    if (list === "requirements") {
      result.requirements = result.requirements.map((r) =>
        r.id !== id || (entry.decision === "confirmed" && r.priority === entry.value)
          ? r
          : { ...r, priority: entry.value as Priority, priority_source: "candidate" },
      );
    } else if (list === "problems") {
      const problems = (result.problems ?? []).flatMap((p) => {
        if (p.id !== id) return [p];
        const fact = answeredFact(entry, { value: p.text, origin: p.origin });
        return fact ? [{ id: p.id, text: fact.value, origin: fact.origin }] : [];
      });
      result.problems = problems.length > 0 ? problems : null;
    } else if (entry.item === "technical_role" || entry.item === "ai_role") {
      result[entry.item] = entry.value as boolean;
    } else if (entry.item === "market_types") {
      result.market_types = answeredFact(entry, result.market_types);
    } else if (entry.item !== "extraction") {
      const key = entry.item as "title" | "company" | "seniority" | "company_context" | "industry";
      result[key] = answeredFact(entry, result[key]);
    }
  }
  return result;
}

/** A field of vacancy.json as a fact. */
function fieldFact(value: string | null): Fact | null {
  return value === null ? null : { value, origin: { kind: "vacancy", quote: value, date: null } };
}

/**
 * Accepts the analysis of a vacancy: checks the draft, every quote and every reference, then writes `analysis.json`.
 * Earlier answers of the candidate are kept and applied again.
 */
export function saveAnalysis(root: string, vacancyId: string, draft: unknown, options: SaveOptions = {}): VacancyAnalysis {
  const vacancy = requireVacancy(root, vacancyId);
  const content = validateDraft("analysis", draft);
  const inputs = inputsToRecord(root, "analysis", vacancyId, options);
  const previous = readAnalysis(root, vacancyId);
  const sameVacancy = previous !== null && inputChanges(previous.inputs, inputs).length === 0;

  const base: VacancyAnalysis = {
    schema_version: WRITER_VERSION,
    vacancy_id: vacancyId,
    created_at: (options.now ?? new Date()).toISOString(),
    usage: options.usage ?? null,
    inputs,
    title: fieldFact(vacancy.title),
    company: fieldFact(vacancy.company),
    ...content,
    review: null,
  };
  // Check the draft alone first, so a violation is about what the step gave.
  validateAnalysis(base, { vacancy });

  const dropped: string[] = [];
  const review = (previous?.review ?? []).filter(({ item, decision }) => {
    // A text extracted again is a new text to look at.
    if (item === "extraction") return sameVacancy;
    if (valueOf(base, item) !== undefined || decision === "skipped") return true;
    if (sameVacancy) dropped.push(`/${item.split("/")[0]}: "${item.split("/")[1]}" was answered by the candidate and must be kept`);
    return false;
  });
  if (dropped.length > 0) throw new ContractError("Draft of analysis.json", dropped);

  const analysis = validateAnalysis(applyReview(base, review), { vacancy });
  writeJson(join(vacancyDir(root, vacancyId), "analysis.json"), analysis);
  return analysis;
}

/** An answer of the candidate about a vacancy. `value` is given only with "corrected". */
export interface VacancyAnswer {
  item: string;
  decision: ReviewDecision;
  value?: ReviewValue;
}

export interface AnswerOptions {
  /** Defaults to the current time; its UTC day is the date of the answers. */
  now?: Date;
  /** Settles every other open item: a proposal is confirmed as shown, a missing optional value is skipped. */
  rest?: boolean;
}

function wrongValue(item: string, value: ReviewValue | undefined): string | null {
  const [key] = item.split("/");
  if (key === "requirements") return value === "must_have" || value === "nice_to_have" ? null : "must be must_have or nice_to_have";
  if (key === "technical_role" || key === "ai_role") return typeof value === "boolean" ? null : "must be true or false";
  if (key === "market_types") {
    const ok = Array.isArray(value) && value.length > 0 && value.every((type) => type === "B2B" || type === "B2C");
    return ok ? null : "must be a list of B2B, B2C";
  }
  return typeof value === "string" && value.trim() !== "" ? null : "must be a text";
}

/** Checks the outer shape of answers that come from a file or a page. */
export function checkAnswerList(answers: unknown, contract: string, valueKey: string): void {
  const ok =
    Array.isArray(answers) &&
    answers.every(
      (a: unknown) =>
        a !== null &&
        typeof a === "object" &&
        typeof (a as VacancyAnswer).item === "string" &&
        ["confirmed", "corrected", "skipped"].includes((a as VacancyAnswer).decision) &&
        Object.keys(a).every((key) => ["item", "decision", valueKey].includes(key)),
    );
  if (!ok) {
    throw new ContractError(contract, [
      `/: must be a list of { item, decision: "confirmed" | "corrected" | "skipped", ${valueKey} (only for "corrected") }`,
    ]);
  }
}

/** Stores the candidate's answers about a vacancy in its `analysis.json`. They apply in every group. */
export function answerVacancy(root: string, vacancyId: string, answers: VacancyAnswer[], options: AnswerOptions = {}): VacancyAnalysis {
  const contract = "Answers about the vacancy";
  checkAnswerList(answers, contract, "value");
  const vacancy = requireVacancy(root, vacancyId);
  const analysis = readAnalysis(root, vacancyId);
  if (!analysis) throw new StorageError("not_ready", `The vacancy has no analysis yet: ${vacancyId}`);
  const changes = inputChanges(analysis.inputs, stepInputs(root, "analysis", vacancyId));
  if (changes.length > 0) throw new StorageError("not_ready", `Analyse the vacancy again first: ${changes.join("; ")}`);

  const all = [...answers];
  if (options.rest) {
    for (const { item, reason, required } of openVacancyItems(vacancy, analysis)) {
      if (answers.some((answer) => answer.item === item) || (reason === "missing" && required)) continue;
      all.push({ item, decision: reason === "missing" ? "skipped" : "confirmed" });
    }
  }

  const date = (options.now ?? new Date()).toISOString().slice(0, 10);
  const violations: string[] = [];
  const entries = all.map(({ item, decision, value }, i): ReviewEntry => {
    const current = valueOf(analysis, item);
    const fail = (message: string): void => void violations.push(`/${i} (${item}): ${message}`);
    if (all.findIndex((answer) => answer.item === item) < i) fail("answered twice");
    if (current === undefined) fail("the analysis has no such item");
    else if (item === "extraction" && decision !== "confirmed") fail("correct the title or the company instead, then confirm it");
    else if (decision === "corrected") {
      const wrong = wrongValue(item, value);
      if (wrong) fail(`value ${wrong}`);
    } else if (value !== undefined && value !== null) fail(`value is only for "corrected"`);
    else if (decision === "confirmed" && current === null && item !== "extraction") fail("there is no value to confirm");
    else if (decision === "skipped" && /^(title|technical_role|ai_role|requirements\/.*)$/.test(item)) fail("cannot be skipped");
    const kept = decision === "corrected" ? (value ?? null) : decision === "confirmed" ? (current ?? null) : null;
    return { item, decision, value: kept, date };
  });
  if (options.rest && !analysis.title && !all.some(({ item }) => item === "title")) {
    violations.push("/ (title): the vacancy has no title, the candidate must give one");
  }
  if (violations.length > 0) throw new ContractError(contract, violations);

  const replaced = new Set(entries.map(({ item }) => item));
  const review = [...(analysis.review ?? []).filter(({ item }) => !replaced.has(item)), ...entries];
  const result = validateAnalysis(applyReview(analysis, review), { vacancy });
  writeJson(join(vacancyDir(root, vacancyId), "analysis.json"), result);
  return result;
}

