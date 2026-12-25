// Drafts: what the agent gives for a step. A draft is the contract without the keys code writes, so a model that
// gives a count, a hash or a confirmation of its own is rejected.
import type { SchemaObject } from "ajv";
import analysisSchema from "../../../contract/analysis.schema.json" with { type: "json" };
import cvSchema from "../../../contract/cv.schema.json" with { type: "json" };
import matchSchema from "../../../contract/match.schema.json" with { type: "json" };
import requirementsSchema from "../../../contract/requirements.schema.json" with { type: "json" };
import { ContractError } from "../error.ts";
import { compileSchema } from "../schema.ts";
import type {
  AnalysisDraft,
  CvDraft,
  GroupMatch,
  GroupRequirements,
  MatchDraft,
  RequirementsDraft,
  TailoredCv,
} from "./types.ts";

const SERVICE = ["schema_version", "created_at", "usage", "inputs"];

interface LooseSchema extends SchemaObject {
  properties: Record<string, unknown>;
  required: string[];
}

function without(schema: LooseSchema, keys: string[]): LooseSchema {
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties).filter(([key]) => !keys.includes(key))),
    required: schema.required.filter((key) => !keys.includes(key)),
  };
}

function draftOf(schema: LooseSchema, keys: string[], change: (definitions: Record<string, LooseSchema>) => void = () => {}): LooseSchema {
  const draft = without(structuredClone(schema), keys);
  draft.$id = String(schema.$id).replace(".schema.json", ".draft.schema.json");
  draft.title = `${String(schema.title)}, draft`;
  change(draft.definitions as Record<string, LooseSchema>);
  return draft;
}

/** Definition `name`, with property `key` limited to `values`. */
function limit(definitions: Record<string, LooseSchema>, name: string, key: string, values: string[]): void {
  const definition = definitions[name];
  if (!definition) throw new Error(`No definition ${name}`);
  definition.properties[key] = { ...(definition.properties[key] as object), enum: values };
}

/** JSON Schemas of the drafts, for the prompts of the steps and for checking what a step gives. */
export const DRAFT_SCHEMAS = {
  analysis: draftOf(analysisSchema, [...SERVICE, "vacancy_id", "title", "company", "review"], (definitions) => {
    limit(definitions, "origin", "kind", ["vacancy", "proposal"]);
    limit(definitions, "requirement", "priority_source", ["stated", "unmarked"]);
  }),
  requirements: draftOf(
    requirementsSchema,
    [
      ...SERVICE,
      "group_id",
      "vacancy_count",
      "responsibilities",
      "keywords",
      "areas_of_work",
      "industries",
      "market_types",
      "languages",
      "technical_role",
      "ai_role",
    ],
    (definitions) => {
      definitions.requirement = without(definitions.requirement as LooseSchema, ["vacancy_count", "must_have_count", "priority"]);
    },
  ),
  match: draftOf(matchSchema, [...SERVICE, "group_id"]),
  cv: draftOf(cvSchema, [...SERVICE, "group_id", "sources"]),
};

interface Drafts {
  analysis: AnalysisDraft;
  requirements: RequirementsDraft;
  match: MatchDraft;
  cv: CvDraft;
}

/** The steps whose result an agent gives. */
export type DraftKind = keyof Drafts;

const CHECKS: Record<DraftKind, (value: unknown) => string[]> = {
  analysis: compileSchema(DRAFT_SCHEMAS.analysis),
  requirements: compileSchema(DRAFT_SCHEMAS.requirements),
  match: compileSchema(DRAFT_SCHEMAS.match),
  cv: compileSchema(DRAFT_SCHEMAS.cv),
};

/** Checks the shape of a draft. Throws ContractError listing every violation. References are checked when it is saved. */
export function validateDraft<K extends DraftKind>(kind: K, value: unknown): Drafts[K] {
  const violations = CHECKS[kind](value);
  if (violations.length > 0) throw new ContractError(`Draft of ${kind}.json`, violations);
  return value as Drafts[K];
}

/** The draft inside a stored file, to change it and save it again. */
export function requirementsDraft(file: GroupRequirements): RequirementsDraft {
  return {
    target_title: file.target_title,
    seniority: file.seniority,
    requirements: file.requirements.map(({ id, text, kind, members }) => ({ id, text, kind, members })),
    problems: file.problems,
  };
}

/** The draft inside a stored file, to change it and save it again. */
export function matchDraft(file: GroupMatch): MatchDraft {
  return { matches: file.matches };
}

/** The draft inside a stored file, for example for the edits of the humanizer. */
export function cvDraft(file: TailoredCv): CvDraft {
  const { header, summary, competencies, skills, experience, projects, education, hobbies } = file;
  return { header, summary, competencies, skills, experience, projects, education, hobbies };
}
