// The coverage report of a CV reader: what it found for each block of the profile. The same for every kind of source.
import type { AgentRun } from "../agent-step/index.ts";
import type { CandidateProfile, ProfileSource } from "../contract/index.ts";

/** Version of the report, `<major>.<minor>`. */
export const COVERAGE_VERSION = "1.1";

export type BlockId =
  | "P-01"
  | "P-02"
  | "P-03"
  | "P-04"
  | "P-05"
  | "P-06"
  | "P-07"
  | "P-08"
  | "P-09"
  | "P-10"
  | "P-11";

/** How a reader gets the facts: `rule` is code that follows a format, `llm` is a model. */
export type ExtractedBy = "rule" | "llm";

/** A field with no value in some or all units of the block. */
export interface FieldGap {
  field: string;
  /** Units without a value. */
  missing: number;
  /** All units of the block that have this field. */
  total: number;
}

export interface BlockCoverage {
  block: BlockId;
  name: string;
  /**
   * `found`: every field the agent would otherwise ask about has a value. `partial`: the block has facts, but some
   * fields are empty or a part of the source meant for the block is in `unmapped` or `dropped`. `missing`: no facts at all.
   */
  status: "found" | "partial" | "missing";
  /** null for a missing block. */
  extracted_by: ExtractedBy | null;
  /** Number of units in a list block; null for a block that is not a list. */
  units: number | null;
  gaps: FieldGap[];
}

/** Text of the source that is not in the profile, or not in the field where it belongs. */
export interface UnmappedText {
  /** The block it would belong to; null when no block holds it. */
  block: BlockId | null;
  place: string;
  reason: string;
  text: string;
}

/** What the report says about the source. The size is an estimate for planning the context, not a billing figure. */
export interface SourceCoverage extends ProfileSource {
  /** The date the source gives for itself, "YYYY-MM-DD"; null when it gives none. */
  source_updated: string | null;
  characters: number;
  estimated_tokens: number;
  estimated_tokens_method: string;
}

export interface CoverageReport {
  report_version: typeof COVERAGE_VERSION;
  reader: { name: string; version: string };
  source: SourceCoverage;
  /** The model and its token use as the agent reported them; null when the reader uses no model. */
  agent: AgentRun | null;
  blocks: BlockCoverage[];
  unmapped: UnmappedText[];
  /** What a model returned and the source does not show. It is not in the profile. */
  dropped: UnmappedText[];
  warnings: string[];
}

export interface CoverageInput {
  profile: CandidateProfile;
  reader: CoverageReport["reader"];
  source: SourceCoverage;
  extractedBy: ExtractedBy;
  agent: AgentRun | null;
  unmapped: UnmappedText[];
  dropped: UnmappedText[];
  warnings: string[];
}

const CHARACTERS_PER_TOKEN = 4;

/** The size of a source text. Four characters per token is the usual rule of thumb for English text. */
export function estimateSize(
  text: string,
): Pick<SourceCoverage, "characters" | "estimated_tokens" | "estimated_tokens_method"> {
  return {
    characters: text.length,
    estimated_tokens: Math.ceil(text.length / CHARACTERS_PER_TOKEN),
    estimated_tokens_method: `characters / ${CHARACTERS_PER_TOKEN}, rounded up; no tokenizer is used`,
  };
}

/** The gaps of a list of units in the given fields. */
function gapsOf<T extends object>(units: T[], fields: (keyof T & string)[], prefix = ""): FieldGap[] {
  return fields.flatMap((field) => {
    const missing = units.filter((unit) => unit[field] === null).length;
    return missing > 0 ? [{ field: `${prefix}${field}`, missing, total: units.length }] : [];
  });
}

interface BlockFacts {
  units: number | null;
  empty: boolean;
  gaps: FieldGap[];
}

function single<T extends object>(value: T, fields: (keyof T & string)[]): BlockFacts {
  const gaps = gapsOf([value], fields);
  return { units: null, empty: gaps.length === fields.length, gaps };
}

function list<T extends object>(units: T[] | null, fields: (keyof T & string)[], more: FieldGap[] = []): BlockFacts {
  return { units: units?.length ?? 0, empty: units === null, gaps: [...gapsOf(units ?? [], fields), ...more] };
}

/** The facts of each block. Only fields the agent asks about count as gaps (`profile-data.md`, "Missing"). */
function blockFacts(profile: CandidateProfile): Record<BlockId, { name: string } & BlockFacts> {
  const { person, search, contacts, education } = profile;
  const { qualifications, certifications } = education;
  const roles = (profile.jobs ?? []).flatMap((job) => job.roles);
  const outside = list(profile.projects, ["context", "period", "result"]);
  return {
    "P-01": { name: "Name and current job title", ...single(person, ["name", "title", "level"]) },
    "P-02": {
      name: "Search goals and location",
      ...single(search, [
        "target_roles",
        "apply_locations",
        "relocation",
        "region",
        "work_formats",
        "current_city",
        "time_zone",
      ]),
    },
    "P-03": { name: "Contacts", ...single(contacts, ["phone", "email", "linkedin", "github"]) },
    "P-04": { name: "Skills", ...list(profile.skills, ["evidence"]) },
    "P-05": {
      name: "Achievements",
      ...list(profile.achievements, ["number", "number_context", "measure", "contribution", "how"]),
    },
    "P-06": {
      name: "Jobs",
      ...list(profile.jobs, ["industry", "market_types"], gapsOf(roles, ["description", "duties"], "roles.")),
    },
    "P-07": {
      name: "Projects outside jobs",
      ...outside,
      units: (outside.units ?? 0) + (profile.period_notes?.length ?? 0),
      empty: outside.empty && profile.period_notes === null,
    },
    "P-08": { name: "Languages", ...list(profile.languages, ["level"]) },
    "P-09": {
      name: "Education and certifications",
      units: (qualifications?.length ?? 0) + (certifications?.length ?? 0),
      empty: qualifications === null && certifications === null,
      gaps: [
        ...single(education, ["qualifications", "certifications"]).gaps,
        ...gapsOf(qualifications ?? [], ["institution", "year"], "qualifications."),
        ...gapsOf(certifications ?? [], ["issuer", "year"], "certifications."),
      ],
    },
    "P-10": { name: "Hobbies", ...list(profile.hobbies, []) },
    "P-11": { name: "Records of the candidate's decisions", ...list(profile.decisions, []) },
  };
}

/** Builds the coverage report from the profile a reader made and what the reader could not place. */
export function buildCoverage(input: CoverageInput): CoverageReport {
  const { profile, reader, source, extractedBy, agent, unmapped, dropped, warnings } = input;
  const blocks = Object.entries(blockFacts(profile)).map(([id, facts]): BlockCoverage => {
    const block = id as BlockId;
    const complete = facts.gaps.length === 0 && ![...unmapped, ...dropped].some((text) => text.block === block);
    const status = facts.empty ? "missing" : complete ? "found" : "partial";
    return {
      block,
      name: facts.name,
      status,
      extracted_by: facts.empty ? null : extractedBy,
      units: facts.units,
      gaps: facts.gaps,
    };
  });
  return { report_version: COVERAGE_VERSION, reader, source, agent, blocks, unmapped, dropped, warnings };
}
