// Types of the writer's files, mirroring `contract/*.schema.json`. The meaning of each field is in the schema.
import type { Period } from "../types.ts";

/** Version of every contract of the writer, `<major>.<minor>`. */
export const WRITER_VERSION = "1.0";

/** `vacancy.json` as the vacancy reader or the vacancy search writes it. Keys of a newer minor version may be present. */
export interface Vacancy {
  schema_version: string;
  source_url: string;
  site: string;
  /** `api`: from the interface of a job source. Only the text of `llm` was read by a model and needs a confirmation. */
  extracted_by: "rule" | "llm" | "api";
  fetched_at: string;
  title: string | null;
  company: string | null;
  hiring_manager: string | null;
  /** Markdown. */
  company_description: string | null;
  tags: string[] | null;
  /** Markdown. */
  description: string;
}

/** Token use as the agent reported it. */
export interface Usage {
  agent: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
}

export type InputKind = "group" | "vacancy" | "analysis" | "requirements" | "match" | "profile";

/** One input a file was built from. */
export interface Input {
  kind: InputKind;
  vacancy_id: string | null;
  sha256: string;
}

export type RequirementKind =
  | "skill"
  | "competency"
  | "soft_skill"
  | "experience"
  | "industry"
  | "language"
  | "education"
  | "certification"
  | "work_condition"
  | "other";
export type Priority = "must_have" | "nice_to_have";
export type MarketType = "B2B" | "B2C";
export type LanguageLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "native";

/** Where a value of the analysis comes from. A `proposal` is not usable until the candidate answers. */
export interface FactOrigin {
  kind: "vacancy" | "proposal" | "agent_confirmed" | "candidate";
  quote: string | null;
  date: string | null;
}

export interface Fact<T = string> {
  value: T;
  origin: FactOrigin;
}

export interface VacancyRequirement {
  id: string;
  text: string;
  kind: RequirementKind;
  priority: Priority;
  priority_source: "stated" | "unmarked" | "candidate";
  quote: string;
}

export interface Responsibility {
  id: string;
  text: string;
  quote: string;
}

export interface VacancyLanguage {
  name: string;
  level: LanguageLevel | null;
  quote: string;
}

export interface VacancyProblem {
  id: string;
  text: string;
  origin: FactOrigin;
}

export type ReviewDecision = "confirmed" | "corrected" | "skipped";
export type ReviewValue = string | string[] | boolean | null;

/** One answer of the candidate about a vacancy. `item` is for example "title" or "problems/prob-scale". */
export interface ReviewEntry {
  item: string;
  decision: ReviewDecision;
  value: ReviewValue;
  /** What the analysis had when the candidate answered. */
  proposed: ReviewValue;
  /** What the replaced vacancy states now, against a corrected value: the candidate is asked again. */
  page_value: ReviewValue;
  date: string;
}

/** `analysis.json`: the reading of one vacancy. */
export interface VacancyAnalysis {
  schema_version: typeof WRITER_VERSION;
  vacancy_id: string;
  created_at: string;
  usage: Usage | null;
  inputs: Input[];
  title: Fact | null;
  company: Fact | null;
  seniority: Fact | null;
  company_context: Fact | null;
  requirements: VacancyRequirement[];
  responsibilities: Responsibility[] | null;
  keywords: { term: string; requirements: string[] | null }[];
  areas_of_work: { name: string; based_on: string[] }[] | null;
  industry: Fact | null;
  market_types: Fact<MarketType[]> | null;
  languages: VacancyLanguage[] | null;
  technical_role: boolean;
  ai_role: boolean;
  problems: VacancyProblem[] | null;
  review: ReviewEntry[] | null;
}

/** `group.json`. */
export interface VacancyGroup {
  schema_version: typeof WRITER_VERSION;
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  vacancy_ids: string[] | null;
}

export interface MergedRequirement {
  id: string;
  text: string;
  kind: RequirementKind;
  members: { vacancy_id: string; requirement_id: string }[];
  vacancy_count: number;
  must_have_count: number;
  priority: Priority;
}

/** A value with the vacancies that have it. */
export interface UnitedValue {
  value: string;
  vacancy_ids: string[];
}

export interface GroupProblem {
  id: string;
  text: string;
  members: { vacancy_id: string; problem_id: string }[];
}

/** `requirements.json`: the merged analysis of a group. */
export interface GroupRequirements {
  schema_version: typeof WRITER_VERSION;
  group_id: string;
  created_at: string;
  usage: Usage | null;
  inputs: Input[];
  vacancy_count: number;
  target_title: string | null;
  seniority: string | null;
  requirements: MergedRequirement[];
  responsibilities: UnitedValue[] | null;
  keywords: { term: string; vacancy_ids: string[]; requirement_ids: string[] | null }[];
  areas_of_work: UnitedValue[] | null;
  industries: UnitedValue[] | null;
  market_types: UnitedValue[] | null;
  languages: { name: string; level: LanguageLevel | null; vacancy_ids: string[] }[] | null;
  technical_role: boolean;
  ai_role: boolean;
  problems: GroupProblem[] | null;
}

export interface RequirementMatch {
  requirement_id: string;
  status: "covered" | "partial" | "gap";
  units: string[] | null;
  missing: string | null;
  question: string | null;
}

/** `match.json`: how the profile covers each merged requirement. */
export interface GroupMatch {
  schema_version: typeof WRITER_VERSION;
  group_id: string;
  created_at: string;
  usage: Usage | null;
  inputs: Input[];
  matches: RequirementMatch[];
}

/** One answer of the candidate about a group. `item` is for example "seniority" or "requirements/mreq-react". */
export interface ConfirmationItem {
  item: string;
  decision: ReviewDecision;
  answer: string | null;
  proposed: string | null;
  members: GroupProblem["members"] | null;
  sha256: string;
  date: string;
  via: "candidate" | "rerun";
}

/** One question about the profile the candidate was asked. The facts themselves are in the profile. */
export interface ProfileQuestion {
  id: string;
  unit: string | null;
  field: string;
  requirement_id: string | null;
  period: Period | null;
  question: string;
  decision: "answered" | "skipped";
  answer: string | null;
  date: string;
}

/** `confirmation.json`. */
export interface GroupConfirmation {
  schema_version: typeof WRITER_VERSION;
  group_id: string;
  confirmed_at: string;
  inputs: Input[];
  items: ConfirmationItem[] | null;
  profile_questions: ProfileQuestion[] | null;
  /** Whether the next merge and match need no second confirmation. */
  rerun_allowed: boolean;
}

/** A text of the CV with the profile units it comes from and the merged requirements it answers. */
export interface CvLine {
  text: string;
  units: string[];
  requirements: string[] | null;
}

export interface CvSummaryLine extends CvLine {
  part: "who" | "does" | "achieved" | "looking_for";
}

export interface CvHeader {
  name: string;
  title: CvLine;
  location: { city: string | null; time_zone: string | null; work_format: string | null; units: string[] };
  contacts: { phone: string | null; email: string | null; linkedin: string | null; github: string | null };
}

export interface CvJob {
  type: "job";
  job_id: string;
  company: string;
  positions: { title: string; period: Period }[];
  intro: CvLine | null;
  bullets: CvLine[] | null;
}

export interface CvExperienceLine {
  type: "line";
  period: Period | null;
  text: string;
  units: string[];
}

export interface CvProject {
  project_id: string;
  name: string;
  period: Period | null;
  link: string | null;
  intro: CvLine;
  bullets: CvLine[] | null;
}

export interface CvEducation {
  unit: string;
  title: string;
  institution: string | null;
  year: string | null;
}

/** `cv.json`: the tailored CV, the input of the PDF creator. */
export interface TailoredCv {
  schema_version: typeof WRITER_VERSION;
  group_id: string;
  created_at: string;
  usage: Usage | null;
  inputs: Input[];
  sources: { vacancy_id: string; source_url: string }[];
  header: CvHeader;
  summary: CvSummaryLine[];
  competencies: CvLine[] | null;
  skills: CvLine[] | null;
  experience: (CvJob | CvExperienceLine)[] | null;
  projects: CvProject[] | null;
  education: CvEducation[] | null;
  hobbies: CvLine[] | null;
}

/** The result of one check (ADR 43). */
export type CheckResult = "pass" | "fail" | "missing_fact" | "not_asked" | "not_applicable" | "overridden" | "pending";

/** The result of a place. partial: a keyword stands in the CV only in another form (GEN-09); code gives it, not the agent. */
export type PlaceResult = CheckResult | "partial";

export interface ReportPlace {
  /** A JSON pointer into cv.json, or a name such as "keyword:TypeScript". */
  place: string;
  /** Where in cv.json a repair would go. */
  at: string[] | null;
  /** A test of the whole CV or of a section: when it fails, the rule fails. */
  whole: boolean;
  result: PlaceResult;
  checked_by: "code" | "agent" | "pdf";
  quote: string | null;
  reason: string | null;
}

export interface ReportRule {
  rule: string;
  title: string;
  set: "cv" | "style" | "layout";
  weight: number;
  result: CheckResult | "partial";
  value: number | null;
  places: ReportPlace[] | null;
}

/** A text that says more than its units do. */
export interface Unbacked {
  place: string;
  quote: string | null;
  reason: string;
  checked_by: "code" | "agent" | "pdf";
}

/** A finding the writer or the humanizer could not fix. */
export interface Declined {
  by: "writer" | "humanizer";
  rule: string | null;
  /** Which check of the rule, when several can fail at the place; see `checkName`. */
  check: string | null;
  place: string;
  /** Hash of what stood at the place. */
  sha256: string;
  reason: string;
}

/** One judgement of the agent, kept to be used again. */
export interface Verdict {
  key: string;
  sha256: string;
  result: CheckResult;
  quote: string | null;
  reason: string;
}

/** `report.json`: the check of a tailored CV. */
export interface CvReport {
  schema_version: typeof WRITER_VERSION;
  group_id: string;
  created_at: string;
  usage: Usage | null;
  cv_sha256: string;
  questions_sha256: string;
  pdf_sha256: string | null;
  verdict: "blocked" | "failed" | "passed";
  preliminary: boolean;
  scores: { cv: number | null; style: number | null };
  warnings: string[] | null;
  unbacked: Unbacked[] | null;
  rules: ReportRule[];
  page_excess: { pages: number; lines: number; height_mm: number } | null;
  rounds: { writer: number; humanizer: number; after_pdf: number };
  edits: { place: string; before: string; after: string }[] | null;
  reverted: { place: string; text: string; reason: string }[] | null;
  declined: Declined[] | null;
  verdicts: Verdict[] | null;
}

type Service = "schema_version" | "created_at" | "usage" | "inputs";

/** What a step gives for `analysis.json`; code adds the rest. */
export type AnalysisDraft = Omit<VacancyAnalysis, Service | "vacancy_id" | "title" | "company" | "review">;
/** What a step gives for one merged requirement; code counts. */
export type MergedRequirementDraft = Omit<MergedRequirement, "vacancy_count" | "must_have_count" | "priority">;
/** What a step gives for `requirements.json`; code adds counts, unions, flags and the order. */
export interface RequirementsDraft extends Pick<GroupRequirements, "target_title" | "seniority" | "problems"> {
  requirements: MergedRequirementDraft[];
}
/** What a step gives for `match.json`. */
export type MatchDraft = Pick<GroupMatch, "matches">;
/** What a step gives for `cv.json`. */
export type CvDraft = Omit<TailoredCv, Service | "group_id" | "sources">;
