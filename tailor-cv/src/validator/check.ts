// One check of a rule: what code has found, what the agent has to judge, what waits for the PDF (ADR 43).
import type { CandidateProfile, CheckResult, CvDraft, GroupMatch, GroupRequirements, PlaceResult, ProfileQuestion, Vacancy, VacancyAnalysis } from "../contract/index.ts";
import type { ComputedFacts } from "../profile/computed.ts";
import type { PdfReport } from "../storage/index.ts";
import type { Thresholds } from "../writer/cards.ts";
import type { Line } from "./text.ts";

/** Everything a check may look at. */
export interface CheckContext {
  cv: CvDraft;
  lines: Line[];
  profile: CandidateProfile;
  /** For the day the CV was written: the years must not change later by themselves. */
  computed: ComputedFacts;
  requirements: GroupRequirements;
  match: GroupMatch;
  /** The questions about the profile the candidate has a record of. */
  asked: ProfileQuestion[];
  vacancies: { vacancy: Vacancy; analysis: VacancyAnalysis }[];
  phrases: Map<string, string[]>;
  thresholds: Thresholds;
  /** null while there is no PDF of this CV. */
  pdf: PdfReport | null;
}

export interface Outcome {
  result: CheckResult;
  quote: string | null;
  reason: string | null;
}

/** What the agent has to judge. */
export interface Ask {
  /** The part of the CV the answer depends on: another content is judged again. */
  scope: unknown;
  /** What code already knows, for the agent. */
  hint?: string;
  /** Results besides pass and fail. */
  allow?: CheckResult[];
  /** The question is whether something is there: a pass holds while its quote stands in the CV. */
  exists?: boolean;
}

export interface Check {
  /** null: whether a text is backed by the profile, which comes before any rule. */
  rule: string | null;
  /** A JSON pointer into cv.json or a name such as "keyword:TypeScript". */
  place: string;
  /** Where a repair would go. */
  at: string[];
  /** A test of the whole CV or a section: when it fails, the rule fails. */
  whole: boolean;
  /** The units and the merged requirements it is about, for overrides and questions. */
  units: string[];
  requirements: string[];
  code: Outcome | null;
  /** Only when code has not failed it. */
  ask: Ask | null;
  /** From the rendered file; "pending" while there is none. */
  pdf: Outcome | "pending" | null;
  /**
   * Whether the writer may answer that a fact is missing: true where a repair can need one. It answers a failure the
   * agent found; what code fails, code has seen in the profile, but for the checks with "also_code".
   */
  factual: boolean | "also_code";
  /** The word code did not find: when the agent finds it in another form, the place passes only in part (GEN-09). */
  exact?: string;
}

export const PASS: Outcome = { result: "pass", quote: null, reason: null };
export const fail = (reason: string, quote: string | null = null): Outcome => ({ result: "fail", quote, reason });
export const skip = (reason: string): Outcome => ({ result: "not_applicable", quote: null, reason });

/** A question on record about this unit and field, or this requirement. */
export function askedAbout(asked: ProfileQuestion[], about: { unit?: string | null; field?: string; requirement?: string }): ProfileQuestion | undefined {
  return asked.find(
    ({ unit, field, requirement_id }) =>
      (about.requirement !== undefined && requirement_id === about.requirement) || (about.field !== undefined && unit === (about.unit ?? null) && field === about.field),
  );
}

/** The profile lacks a fact: whether the candidate was asked for it decides which result it is. */
export function lacking(asked: ProfileQuestion[], about: Parameters<typeof askedAbout>[1], what: string): Outcome {
  const question = askedAbout(asked, about);
  return question
    ? { result: "missing_fact", quote: null, reason: `The profile has no ${what}; the candidate was asked on ${question.date}.` }
    : { result: "not_asked", quote: null, reason: `The profile has no ${what}, and the candidate was not asked.` };
}

/** Which of several results of one place holds: a failure beats every other one. */
const ORDER: PlaceResult[] = ["fail", "not_asked", "missing_fact", "pending", "overridden", "partial", "pass", "not_applicable"];

export function worst<T extends { result: PlaceResult }>(outcomes: T[]): T | undefined {
  return [...outcomes].sort((a, b) => ORDER.indexOf(a.result) - ORDER.indexOf(b.result))[0];
}
