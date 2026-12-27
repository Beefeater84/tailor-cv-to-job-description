// Vacancies of `data/vacancies/`: the frozen copy, the analysis and the candidate's answers about it.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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
import { StorageError, isBroken, listIds, readUnlessBroken, replaceJson, slug, vacancyDir, writeJson } from "./files.ts";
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

/** What the id of a vacancy ends with: it is made from the address. */
const idEnd = (url: string): string => createHash("sha256").update(url).digest("hex").slice(0, 10);

/** The stored copy of the vacancy with this address (`URL.href`); `vacancy` is null when the copy is broken. */
function findCopy(root: string, url: string, ids = listIds(root, "vacancies")): { id: string; vacancy: Vacancy | null } | null {
  const end = idEnd(url);
  for (const id of ids) {
    if (!id.endsWith(end)) continue;
    // The id is made from the URL, so a broken copy with this id is a copy of this vacancy.
    const vacancy = readUnlessBroken(() => requireVacancy(root, id));
    if (!vacancy || new URL(vacancy.source_url).href === url) return { id, vacancy };
  }
  return null;
}

/** The id of the stored vacancy with one of these addresses, the first one first; null when there is none that can be read. */
export function findVacancy(root: string, sourceUrls: string[]): string | null {
  const ids = listIds(root, "vacancies");
  for (const url of sourceUrls) {
    const copy = URL.canParse(url) ? findCopy(root, new URL(url).href, ids) : null;
    if (copy?.vacancy) return copy.id;
  }
  return null;
}

/**
 * Copies a vacancy (the parsed `vacancy.json` of the vacancy reader) into the storage. `source_url` identifies it:
 * the same URL gives the same id. A copy that differs only in `fetched_at` is not replaced.
 */
export function addVacancy(root: string, value: unknown): AddedVacancy {
  const vacancy = validateVacancy(value);
  const url = new URL(vacancy.source_url).href;
  const copy = findCopy(root, url);
  if (copy) {
    if (copy.vacancy && vacancyHash(copy.vacancy) === vacancyHash(vacancy)) return { id: copy.id, status: "unchanged" };
    replaceJson(join(vacancyDir(root, copy.id), "vacancy.json"), vacancy, copy.vacancy === null);
    return { id: copy.id, status: "replaced" };
  }
  const name = slug([vacancy.company ?? vacancy.site, vacancy.title ?? ""].join(" "), 60);
  const id = name ? `${name}-${idEnd(url)}` : idEnd(url);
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
  /**
   * missing: there is no value. proposal: the agent proposes `value`. extraction: the text came from the LLM fallback.
   * changed: the candidate corrected the item to `value`, and the replaced vacancy now states `page_value`.
   */
  reason: "missing" | "proposal" | "extraction" | "changed";
  value: ReviewValue;
  page_value: ReviewValue;
  /** false: the candidate may skip it, and the value stays null. */
  required: boolean;
}

const FACTS = ["seniority", "company_context", "industry", "market_types"] as const;

/** What the candidate must still answer about a vacancy (ADR 34, "One confirmation"). */
export function openVacancyItems(vacancy: Vacancy, analysis: VacancyAnalysis): OpenVacancyItem[] {
  const answered = new Set((analysis.review ?? []).map(({ item }) => item));
  const open: OpenVacancyItem[] = [];
  const ask = (item: string, reason: OpenVacancyItem["reason"], value: ReviewValue = null, required = false): void =>
    void open.push({ item, reason, value, page_value: null, required });
  if (vacancy.extracted_by === "llm" && !answered.has("extraction")) {
    ask("extraction", "extraction", null, true);
  }
  if (!analysis.title) ask("title", "missing", null, true);
  for (const item of ["company", ...FACTS] as const) {
    const fact = analysis[item];
    if (fact?.origin.kind === "proposal") ask(item, "proposal", fact.value);
    else if (!fact && !answered.has(item)) ask(item, "missing");
  }
  for (const { id, text, origin } of analysis.problems ?? []) {
    if (origin.kind === "proposal") ask(`problems/${id}`, "proposal", text);
  }
  for (const { item, value, page_value } of analysis.review ?? []) {
    if (page_value !== null) open.push({ item, reason: "changed", value, page_value, required: false });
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
      // A skipped problem was taken out; an answer given later puts it back.
      if (!result.problems?.some((p) => p.id === id)) {
        const fact = answeredFact<string>(entry, null);
        if (fact) result.problems = [...(result.problems ?? []), { id: id ?? "", text: fact.value, origin: fact.origin }];
        continue;
      }
      const problems = result.problems.flatMap((p) => {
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

function sameValue(a: ReviewValue | undefined, b: ReviewValue): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The value the page itself states for an item; undefined for a proposal, a default or no value. */
function statedValue(analysis: VacancyAnalysis, item: string): ReviewValue | undefined {
  const [list, id] = item.split("/");
  if (list === "requirements") {
    const requirement = analysis.requirements.find((r) => r.id === id);
    return requirement?.priority_source === "stated" ? requirement.priority : undefined;
  }
  if (item !== "title" && item !== "company" && !FACTS.some((fact) => fact === item)) return undefined;
  const fact = analysis[item as "title" | (typeof FACTS)[number]];
  return fact?.origin.kind === "vacancy" ? fact.value : undefined;
}

/**
 * The answers that still hold for a replaced vacancy text. Confirmed: only when the new reading gives the same value.
 * Corrected: kept, and asked again when the page now states something else. Skipped: until there is something new to
 * answer. An answer about an item that is gone goes too.
 */
function reviewOfNewText(review: ReviewEntry[], reading: VacancyAnalysis): ReviewEntry[] {
  return review.flatMap((entry) => {
    const value = valueOf(reading, entry.item);
    if (entry.item === "extraction") return [];
    if (entry.decision === "skipped") {
      return value === undefined || value === null || sameValue(value, entry.proposed) ? [entry] : [];
    }
    if (value === undefined) return [];
    if (entry.decision === "confirmed") return sameValue(value, entry.value) ? [entry] : [];
    const stated = statedValue(reading, entry.item);
    const changed = stated !== undefined && !sameValue(stated, entry.value) && !sameValue(stated, entry.proposed);
    return [{ ...entry, page_value: changed ? stated : null }];
  });
}

/** The answers after a new reading of the same text: a question about what the page states now follows that reading. */
function reviewOfSameText(review: ReviewEntry[], reading: VacancyAnalysis): ReviewEntry[] {
  return review.map((entry) => {
    if (entry.page_value === null) return entry;
    const stated = statedValue(reading, entry.item);
    return { ...entry, page_value: stated === undefined || sameValue(stated, entry.value) ? null : stated };
  });
}

/** The answers inside a broken `analysis.json`, when they can still be read. */
function salvagedReview(root: string, vacancyId: string, reading: VacancyAnalysis): ReviewEntry[] {
  try {
    const text = readFileSync(join(vacancyDir(root, vacancyId), "analysis.json"), "utf8").replace(/^\uFEFF/, "");
    const { review } = JSON.parse(text) as VacancyAnalysis;
    return validateAnalysis({ ...reading, review }).review ?? [];
  } catch {
    return [];
  }
}

/** A field of vacancy.json as a fact. */
function fieldFact(value: string | null): Fact | null {
  return value === null ? null : { value, origin: { kind: "vacancy", quote: value, date: null } };
}

/**
 * Accepts the analysis of a vacancy: checks the draft, every quote and every reference, then writes `analysis.json`.
 * Earlier answers of the candidate are kept and applied again; after a replaced vacancy text, those that still hold.
 * A broken `analysis.json` is replaced: it is kept beside the new one, and its answers are used when they can be read.
 */
export function saveAnalysis(root: string, vacancyId: string, draft: unknown, options: SaveOptions = {}): VacancyAnalysis {
  const vacancy = requireVacancy(root, vacancyId);
  const content = validateDraft("analysis", draft);
  const inputs = inputsToRecord(root, "analysis", vacancyId, options);
  let broken = false;
  let previous: VacancyAnalysis | null = null;
  try {
    previous = readAnalysis(root, vacancyId);
  } catch (error) {
    if (!isBroken(error)) throw error;
    broken = true;
  }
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

  const earlier = broken ? salvagedReview(root, vacancyId, base) : (previous?.review ?? []);
  const review = sameVacancy ? reviewOfSameText(earlier, base) : reviewOfNewText(earlier, base);
  const dropped = review.filter(({ item, decision }) => valueOf(base, item) === undefined && decision !== "skipped");
  if (dropped.length > 0) {
    throw new ContractError(
      "Draft of analysis.json",
      dropped.map(({ item }) => `/${item.split("/")[0]}: "${item.split("/")[1]}" was answered by the candidate and must be kept`),
    );
  }

  const analysis = validateAnalysis(applyReview(base, review), { vacancy });
  replaceJson(join(vacancyDir(root, vacancyId), "analysis.json"), analysis, broken);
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
  /** Settles every other open item: a value is confirmed as shown, a missing optional value is skipped. Never the text of the LLM fallback. */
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
      if (answers.some((answer) => answer.item === item) || (reason === "missing" && required) || reason === "extraction") continue;
      all.push({ item, decision: reason === "missing" ? "skipped" : "confirmed" });
    }
  }

  const date = (options.now ?? new Date()).toISOString().slice(0, 10);
  const violations: string[] = [];
  const entries = all.map(({ item, decision, value }, i): ReviewEntry => {
    const before = analysis.review?.find((entry) => entry.item === item);
    const now = valueOf(analysis, item);
    // A skipped item has no value any more; the candidate now answers what was proposed.
    const current = before?.decision === "skipped" && (now ?? null) === null ? before.proposed : now;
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
    const proposed = before ? (before.page_value ?? before.proposed) : (current ?? null);
    // Confirming an own correction again leaves it a correction.
    const again = decision === "confirmed" && before?.decision === "corrected";
    return { item, decision: again ? "corrected" : decision, value: kept, proposed, page_value: null, date };
  });
  if (options.rest && openVacancyItems(vacancy, analysis).some(({ reason }) => reason === "extraction") && !answers.some(({ item }) => item === "extraction")) {
    violations.push("/ (extraction): the text was read by a model: the candidate must say that it is the right vacancy, the rest does not cover it");
  }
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

