// The check of a CV and the humanizer as steps of the connected agent: prepare a work folder, accept the result.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ContractError, WRITER_VERSION, cvDraft, hasQuote, hasTerm } from "../contract/index.ts";
import type { CandidateProfile, CheckResult, CvDraft, CvReport, GroupMatch, GroupRequirements, TailoredCv, Usage, Vacancy, VacancyAnalysis, Verdict } from "../contract/index.ts";
import { HUMANIZER_SCHEMA, checkEdits, humanizerInstructions } from "../humanizer/index.ts";
import type { StyleEdits, StyleFinding, StyledText } from "../humanizer/index.ts";
import { wholeProfile } from "../profile/view.ts";
import {
  StorageError,
  cvFileHash,
  groupStatus,
  hashOf,
  questionsHash,
  readAnalysis,
  readConfirmation,
  readCv,
  readGroup,
  readMatch,
  readPdfReport,
  readProfile,
  readReport,
  readRequirements,
  readUnlessBroken,
  readVacancy,
  saveCv,
  saveReport,
  stepInputs,
} from "../storage/index.ts";
import { phraseLists, renderCard, ruleCards, thresholds } from "../writer/cards.ts";
import type { RuleCard } from "../writer/cards.ts";
import { candidateSays, requirementsInput } from "../writer/inputs.ts";
import { facts, skillNotes } from "../writer/match.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "../writer/step.ts";
import type { ByCode, PrepareOptions, Prepared, WriterMeta } from "../writer/step.ts";
import type { CheckContext } from "./check.ts";
import { checkedCards, evaluate, planChecks, verdictFor, verdictHash } from "./evaluate.ts";
import type { PlannedCheck, Question } from "./evaluate.ts";
import { MAX_ROUNDS, nextRepair } from "./repairs.ts";
import { RULE_CHECKS } from "./rules.ts";
import { WORDED, cvLines, valueAt } from "./text.ts";

export const CV_CHECK = "writer-cv-check";
export const CV_HUMANIZE = "writer-cv-humanize";

interface CheckMeta extends WriterMeta {
  /** Hash of the bytes of the judged cv.json. */
  cv: string;
  /** Hash of the open questions: another set means other cards or other answers of the candidate. */
  questions: string;
  /** Hash of what the candidate had been asked. */
  asked: string;
}

interface HumanizeMeta extends WriterMeta {
  cv: string;
  texts: (StyledText & { place: string })[];
  findings: StyleFinding[];
}

interface Judgement {
  rule: string | null;
  place: string;
  result: CheckResult;
  quote: string | null;
  reason: string;
}

const RESULTS: CheckResult[] = ["pass", "fail", "missing_fact", "not_asked", "not_applicable", "overridden"];
const CHECK_SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      minItems: 1,
      description: "One for every entry of checks.json, in the same order.",
      items: {
        type: "object",
        properties: {
          rule: { type: ["string", "null"], minLength: 1, description: "As in checks.json." },
          place: { type: "string", minLength: 1, description: "As in checks.json." },
          result: { enum: RESULTS, description: "One of the `results` of the check." },
          quote: { type: ["string", "null"], pattern: "\\S", description: "Words of the CV, exactly as they stand there; null only for something absent." },
          reason: { type: "string", pattern: "\\S", description: "Why, in a short sentence; for something absent, what is absent." },
        },
        required: ["rule", "place", "result", "quote", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["verdicts"],
  additionalProperties: false,
};

const checkStep = (instructions?: string) => writerStep<CheckMeta, { verdicts: Judgement[] }>("cv-check", CHECK_SCHEMA, instructions);
const humanizeStep = (instructions?: string) => writerStep<HumanizeMeta, StyleEdits>("cv-humanize", HUMANIZER_SCHEMA, instructions);

/** What a check of the current CV works with. */
interface State {
  groupId: string;
  cv: TailoredCv;
  cvHash: string;
  /** What the candidate had been asked when the verdicts were made. */
  askedHash: string;
  context: CheckContext;
  cards: RuleCard[];
  checks: PlannedCheck[];
  previous: CvReport | null;
  /** The verdicts of earlier checks that may still hold. */
  verdicts: Verdict[];
}

/** Plans the checks of a draft inside the same group. */
function plan(root: string, groupId: string, cv: TailoredCv, draft: CvDraft): { context: CheckContext; cards: RuleCard[]; checks: PlannedCheck[] } {
  const profile = readProfile(root) as CandidateProfile;
  const context: CheckContext = {
    cv: draft,
    lines: cvLines(draft),
    profile,
    computed: facts(profile, new Date(cv.created_at)),
    requirements: readRequirements(root, groupId) as GroupRequirements,
    match: readMatch(root, groupId) as GroupMatch,
    asked: readConfirmation(root, groupId)?.profile_questions ?? [],
    vacancies: (readGroup(root, groupId)?.vacancy_ids ?? []).map((id) => ({ vacancy: readVacancy(root, id) as Vacancy, analysis: readAnalysis(root, id) as VacancyAnalysis })),
    phrases: phraseLists(),
    thresholds: thresholds(),
    pdf: readPdfReport(root, groupId),
  };
  const cards = checkedCards();
  return { context, cards, checks: planChecks(context, cards, hashOf(cv.inputs)) };
}

function load(root: string, groupId: string): State {
  const { cv: status } = groupStatus(root, groupId);
  if (status.state !== "current") throw new StorageError("not_ready", `cv.json is ${status.state}${status.reasons.length > 0 ? `: ${status.reasons.join("; ")}` : ""}`);
  const cv = readCv(root, groupId) as TailoredCv;
  const previous = readUnlessBroken(() => readReport(root, groupId));
  // An answer of the candidate can change only what a missing fact has decided.
  const askedHash = questionsHash(readConfirmation(root, groupId));
  const asked = previous?.questions_sha256 === askedHash;
  const verdicts = (previous?.verdicts ?? []).filter(({ result }) => asked || !["not_asked", "missing_fact"].includes(result));
  return { groupId, cv, cvHash: cvFileHash(root, groupId) as string, askedHash, previous, verdicts, ...plan(root, groupId, cv, cvDraft(cv)) };
}

const openQuestions = ({ checks, verdicts }: State): Question[] => checks.flatMap(({ question }) => (question && !verdictFor(question, verdicts) ? [question] : []));
const setOf = (questions: Question[]): string => hashOf(questions.map(({ rule, place, sha256 }) => [rule, place, sha256]));

function checkInstructions(cards: RuleCard[], questions: Question[]): string {
  const rules = cards
    .filter(({ id }) => questions.some(({ rule }) => rule === id))
    .map((card) => `${renderCard(card, ["Rule", "Check", "Limits"])}\n- **You judge**: ${RULE_CHECKS[card.id]?.judge ?? "whether a decision of the candidate covers the place."}`);
  const hasFacts = questions.some(({ rule }) => rule === null);
  return readFileSync(fileURLToPath(new URL("./prompts/check.md", import.meta.url)), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\{\{#facts\}\}\n([\s\S]*?)\{\{\/facts\}\}\n/, (_, text: string) => (hasFacts ? text : ""))
    .replace("{{rules}}", () => (rules.length > 0 ? rules.join("\n\n") : "No rule is left to judge."));
}

/** Checks the current CV. Code does its part; the agent gets only what no earlier verdict covers. */
export async function prepareCheck(root: string, groupId: string, options: PrepareOptions = {}): Promise<Prepared | ByCode> {
  const state = load(root, groupId);
  const questions = openQuestions(state);
  if (questions.length === 0) {
    finish(root, state, null, options.now);
    return { state: "done", how: "nothing the agent has to judge has changed", changes: [] };
  }
  const { cv, context, cards } = state;
  const { requirements, match, profile } = context;
  return prepareWriterStep(root, checkStep(checkInstructions(cards, questions)), {
    ...options,
    meta: { id: groupId, inputs: stepInputs(root, "cv", groupId), cv: state.cvHash, questions: setOf(questions), asked: state.askedHash },
    inputs: [
      jsonInput("checks.json", "what to judge.", questions.map(({ rule, place, about, results }) => ({ rule, place, about, results }))),
      jsonInput("cv.json", "the CV.", cvDraft(cv)),
      jsonInput("requirements.json", "what the vacancies ask for, and what of the profile shows it.", requirementsInput(requirements, match, candidateSays(readConfirmation(root, groupId)))),
      jsonInput("profile.json", "the candidate's profile.", { ...wholeProfile(profile, skillNotes(root)), computed: context.computed }),
      jsonInput("asked.json", "what the candidate has been asked.", context.asked.map(({ unit, field, requirement_id, period, question, decision, answer, date }) => ({ unit, field, requirement_id, period, question, decision, answer, date }))),
    ],
  });
}

/** What is wrong with the verdicts, all at once. */
function checkVerdicts(given: Judgement[], questions: Question[], { asked, profile }: CheckContext): string[] {
  const violations: string[] = [];
  const name = ({ rule, place }: Pick<Question, "rule" | "place">): string => `${rule ?? "null"} at "${place}"`;
  const find = (entry: Pick<Question, "rule" | "place">) => questions.find(({ rule, place }) => rule === entry.rule && place === entry.place);
  given.forEach((entry, i) => {
    const at = `/verdicts/${i}`;
    const question = find(entry);
    if (!question) return void violations.push(`${at}: there is no check ${name(entry)}`);
    if (given.findIndex((other) => other.rule === entry.rule && other.place === entry.place) < i) violations.push(`${at}: ${name(entry)} is judged twice`);
    if (!question.results.includes(entry.result)) violations.push(`${at}/result: ${name(entry)} takes ${question.results.join(", ")}`);
    const { quote, result, reason } = entry;
    if (quote !== null && !question.texts.some((text) => hasQuote(text, quote))) violations.push(`${at}/quote: ${JSON.stringify(quote)} is not in the text of this check`);
    if (quote === null && result === "fail" && question.needs_quote) violations.push(`${at}/quote: quote the words that fail, without them nobody can fix it`);
    if (quote === null && entry.rule === null) violations.push(`${at}/quote: quote the words of the text`);
    if (result === "missing_fact" && !asked.some(({ date }) => reason.includes(date))) violations.push(`${at}/reason: name the date of the question in asked.json; without one the result is "not_asked"`);
    if (result === "overridden" && !profile.decisions?.some(({ id, kind, rule }) => kind === "override" && rule === entry.rule && reason.includes(id))) {
      violations.push(`${at}/reason: name the id of the candidate's decision against ${entry.rule}`);
    }
  });
  for (const question of questions) {
    if (!given.some((entry) => entry.rule === question.rule && entry.place === question.place)) violations.push(`/verdicts: there is no verdict on ${name(question)}`);
  }
  return violations;
}

export async function acceptCheck(root: string, dir: string): Promise<CvReport> {
  const { meta, output, save } = await acceptWriterStep(checkStep(), dir);
  const state = load(root, meta.id);
  const questions = openQuestions(state);
  if (state.cvHash !== meta.cv || setOf(questions) !== meta.questions) {
    throw new StorageError("not_ready", "The CV, its inputs or the rules have changed since the check was prepared: prepare it again");
  }
  const violations = checkVerdicts(output.verdicts, questions, state.context);
  if (violations.length > 0) throw new ContractError("Verdicts", violations);
  const fresh = questions.map((question): Verdict => {
    const { result, quote, reason } = output.verdicts.find(({ rule, place }) => rule === question.rule && place === question.place) as Judgement;
    return { key: question.key, sha256: verdictHash(question, result, quote), result, quote, reason };
  });
  // A question recorded since then makes the report stale: what the judge missed may be answered now.
  return finish(root, { ...state, askedHash: meta.asked, verdicts: [...state.verdicts, ...fresh] }, save.usage ?? null);
}

interface Failure {
  places: string[];
  /** For a check of more than one text: the words it is about. */
  quote: string | null;
  reason: string;
}

/** Failures that an edit of the humanizer can have caused, with the texts they are about. */
function failuresOf({ rules, unbacked }: Pick<CvReport, "rules" | "unbacked">): Map<string, Failure> {
  const found = new Map<string, Failure>();
  for (const { place, reason } of unbacked ?? []) found.set(`null ${place}`, { places: [place], quote: null, reason });
  for (const { rule, places } of rules) {
    // GEN-05 repeats the failures of other rules.
    if (rule === "GEN-05" || rule === "LAYOUT-03") continue;
    for (const { place, whole, at, result, quote, reason, checked_by } of places ?? []) {
      if (result !== "fail" || checked_by === "pdf") continue;
      // A section or a job holds many texts: there the quote says which one.
      const single = !whole && /^\/(?:header\/title|(?:summary|competencies|skills|hobbies)\/\d+|.+\/(?:intro|bullets\/\d+))(?:#|$)/.test(place);
      found.set(`${rule} ${place}`, { places: single ? [place.replace(/#.*$/, "")] : (at ?? []), quote: single ? null : quote, reason: `${rule}: ${reason ?? "fails"}` });
    }
  }
  return found;
}

/**
 * The edits that broke something: those at the place of a new failure, with the words it quotes, or without the words
 * the check had passed on. A new failure about
 * another text stays in the report: no edit is to blame for it.
 */
function brokenEdits(edits: NonNullable<CvReport["edits"]>, before: CvReport, now: Pick<CvReport, "rules" | "unbacked">): Map<string, string> {
  const old = failuresOf(before);
  const passed = new Map<string, string>(before.rules.flatMap(({ rule, places }) => (places ?? []).flatMap(({ place, result, quote }) => ((result === "pass" || result === "partial") && quote !== null ? [[`${rule} ${place}`, quote] as const] : []))));
  const broken = new Map<string, string>();
  for (const [key, { places, quote, reason }] of failuresOf(now)) {
    if (old.has(key)) continue;
    // Only a check whether something is there rests on the words it passed on.
    const held = /^\S+ (?:keyword|context|problem|industry|market):/.test(key) ? passed.get(key) : undefined;
    const near = edits.filter(({ place, before: old, after }) => (held && hasQuote(old, held) && !hasQuote(after, held)) || (quote === null ? places.some((at) => at === place || at.startsWith(`${place}/`) || place.startsWith(`${at}/`)) : hasQuote(after, quote)));
    for (const { place } of near) if (!broken.has(place)) broken.set(place, reason);
  }
  return broken;
}

function setText(draft: CvDraft, place: string, text: string): void {
  (valueAt(draft, place) as { text: string }).text = text;
}

/** Writes the report. Edits of the humanizer that broke a rule are taken back first. */
function finish(root: string, state: State, usage: Usage | null, now = new Date()): CvReport {
  const { groupId, cv, cvHash, askedHash, context, cards, checks, previous, verdicts } = state;
  const { used, ...evaluation } = evaluate(checks, context, cards, verdicts, previous?.declined ?? []);
  const report: CvReport = {
    schema_version: WRITER_VERSION,
    group_id: groupId,
    created_at: now.toISOString(),
    usage,
    cv_sha256: cvHash,
    questions_sha256: askedHash,
    pdf_sha256: context.pdf?.pdf.sha256 ?? null,
    ...evaluation,
    rounds: previous?.rounds ?? { writer: 0, humanizer: 0, after_pdf: 0 },
    edits: null,
    reverted: previous?.reverted ?? null,
    declined: previous?.declined ?? null,
    verdicts: used.length > 0 ? used : null,
  };
  const edits = (previous?.edits ?? []).filter(({ place, after }) => valueAt(cvDraft(cv), `${place}/text`) === after);
  const broken = previous && edits.length > 0 ? brokenEdits(edits, previous, evaluation) : new Map<string, string>();
  if (broken.size === 0) return saveReport(root, report);

  const draft = structuredClone(cvDraft(cv));
  const taken = edits.filter(({ place }) => broken.has(place));
  for (const { place, before } of taken) setText(draft, place, before);
  saveCv(root, groupId, draft, { revision: true });
  const reverted = [...(report.reverted ?? []), ...taken.map(({ place, after }) => ({ place, text: after, reason: broken.get(place) ?? "" }))];
  // The verdicts on the texts from before the edits are still there, so often nothing is left to judge. Otherwise the
  // report is about the CV with the edits, and the next step is the check of the few open places.
  const saved = saveReport(root, { ...report, reverted, verdicts });
  const next = load(root, groupId);
  return openQuestions(next).length === 0 ? finish(root, next, usage, now) : saved;
}

/** The current report with what it asks for next; an error when it is not current. */
function currentReport(root: string, groupId: string): CvReport {
  const { report } = groupStatus(root, groupId);
  if (report.state !== "current") throw new StorageError("not_ready", `report.json is ${report.state}: run cv:check first`);
  return readReport(root, groupId) as CvReport;
}

/** The task of the humanizer: the texts, the style rules and the style findings, nothing of the CV or the vacancies. */
export async function prepareHumanize(root: string, groupId: string, options: PrepareOptions = {}): Promise<Prepared> {
  const report = currentReport(root, groupId);
  const cv = readCv(root, groupId) as TailoredCv;
  const draft = cvDraft(cv);
  const repair = nextRepair(report, draft);
  if (repair.step !== "humanize") throw new StorageError("not_ready", `The report has nothing for the humanizer; next is "${repair.step}"`);
  const { keywords } = readRequirements(root, groupId) as GroupRequirements;
  const profile = readProfile(root) as CandidateProfile;
  const terms = [
    ...keywords.map(({ term }) => term),
    ...(profile.skills ?? []).map(({ name }) => name),
    ...(profile.jobs ?? []).flatMap(({ company, projects }) => [company, ...projects.map(({ name }) => name)]),
    ...(profile.projects ?? []).map(({ name }) => name),
  ];
  const texts = cvLines(draft)
    .filter(({ kind }) => WORDED.includes(kind))
    .map(({ at, text, kind }, i) => {
      const keep = [...new Set(terms.filter((term) => hasTerm(text, term)))];
      return { id: `t${i + 1}`, list: kind === "bullet" ? `list-${at.replace(/\/bullets\/\d+$/, "").replace(/\D+/g, at.startsWith("/projects") ? "p" : "e")}` : null, text, keep: keep.length > 0 ? keep : null, place: at };
    });
  const findings = repair.problems.flatMap(({ rule, places, quote, reason }): StyleFinding[] => {
    const ids = texts.filter(({ place }) => places.includes(place)).map(({ id }) => id);
    return ids.length > 0 ? [{ rule, ids, quote, reason }] : [];
  });
  if (findings.length === 0) throw new StorageError("not_ready", "No style finding is about a text the humanizer can change");
  const cards = ruleCards().filter(({ file }) => file.startsWith("style/"));
  const lists = [...phraseLists()].filter(([file]) => file.startsWith("style/")).map(([file, phrases]) => `- \`${file.replace("style/", "")}\`: ${phrases.join("; ")}`);
  const rules = [...cards.map((card) => renderCard(card, ["Rule", "Check", "Limits"])), `### Word lists\n${lists.join("\n")}`].join("\n\n");
  return prepareWriterStep(root, humanizeStep(humanizerInstructions(rules)), {
    ...options,
    meta: { id: groupId, inputs: stepInputs(root, "cv", groupId), cv: report.cv_sha256, texts, findings },
    inputs: [
      jsonInput("texts.json", "the texts.", texts.map(({ id, list, text, keep }) => ({ id, list, text, keep }))),
      jsonInput("findings.json", "what is wrong with them.", findings),
    ],
  });
}

export interface HumanizedCv {
  groupId: string;
  /** Places with a new text; the next check decides whether they stay. */
  edited: string[];
  /** Edits code refused at once, because they break a rule it checks. */
  refused: { place: string; reason: string }[];
  /** Questions for the candidate. */
  flagged: { place: string; reason: string }[];
}

export async function acceptHumanize(root: string, dir: string): Promise<HumanizedCv> {
  const { meta, output, save } = await acceptWriterStep(humanizeStep(), dir);
  if (cvFileHash(root, meta.id) !== meta.cv) throw new StorageError("not_ready", "cv.json has changed since the step was prepared: prepare it again");
  const report = currentReport(root, meta.id);
  const violations = checkEdits(output, meta.texts, meta.findings);
  if (violations.length > 0) throw new ContractError("Edits of the humanizer", violations);

  const cv = readCv(root, meta.id) as TailoredCv;
  const placeOf = (id: string): string => meta.texts.find((text) => text.id === id)?.place as string;
  const failed = (draft: CvDraft): Map<string, string> =>
    new Map(plan(root, meta.id, cv, draft).checks.flatMap(({ rule, place, code }) => (code?.result === "fail" ? [[`${rule} ${place}`, `${rule ? `${rule}: ` : ""}${code.reason}`] as const] : [])));
  // One by one, so that one bad edit does not take the good ones with it.
  let draft = structuredClone(cvDraft(cv));
  let known = failed(draft);
  const edits: NonNullable<CvReport["edits"]> = [];
  const refused: NonNullable<CvReport["reverted"]> = [];
  for (const { id, text } of output.edits) {
    const place = placeOf(id);
    const tried = structuredClone(draft);
    setText(tried, place, text.trim());
    const now = failed(tried);
    const broken = [...now].find(([key]) => !known.has(key));
    if (broken) {
      refused.push({ place, text, reason: broken[1] });
      continue;
    }
    edits.push({ place, before: valueAt(draft, `${place}/text`) as string, after: text.trim() });
    draft = tried;
    known = now;
  }
  const flagged = (output.flagged ?? []).map(({ id, reason }) => ({ place: placeOf(id), reason }));
  const declined = flagged.flatMap(({ place, reason }, i) =>
    meta.findings
      .filter(({ ids }) => ids.includes(output.flagged?.[i]?.id ?? ""))
      .map(({ rule }) => ({ by: "humanizer" as const, rule, check: null, place, sha256: hashOf(valueAt(cvDraft(cv), place)), reason })),
  );
  const reverted = [...(report.reverted ?? []), ...refused];
  const all = [...(report.declined ?? []), ...declined];
  saveReport(root, {
    ...report,
    // Only flags: another run would flag the same.
    rounds: { ...report.rounds, humanizer: output.edits.length > 0 ? report.rounds.humanizer + 1 : MAX_ROUNDS },
    edits: edits.length > 0 ? edits : null,
    reverted: reverted.length > 0 ? reverted : null,
    declined: all.length > 0 ? all : null,
  });
  // After the report: an edit nobody has a record of could not be taken back.
  if (edits.length > 0) saveCv(root, meta.id, draft, { ...save, revision: true });
  // With an unchanged CV the report only has to take in the flags, which needs no agent.
  if (edits.length === 0) await prepareCheck(root, meta.id);
  return { groupId: meta.id, edited: edits.map(({ place }) => place), refused: refused.map(({ place, reason }) => ({ place, reason })), flagged };
}
