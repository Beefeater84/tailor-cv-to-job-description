// Step 4, per group: the match and the facts it needs -> cv.json. Also the rewriting of named places.
import { DRAFT_SCHEMAS, cvDraft, profileUnits } from "../contract/index.ts";
import type { CandidateProfile, CvDraft, GroupMatch, GroupRequirements, TailoredCv } from "../contract/index.ts";
import { selectProfile } from "../profile/view.ts";
import {
  StorageError,
  groupStatus,
  hashOf,
  readConfirmation,
  readCv,
  readMatch,
  readProfile,
  readRequirements,
  saveCv,
  stepInputs,
} from "../storage/index.ts";
import { facts, skillNotes } from "./match.ts";
import { buildInstructions } from "./prompt.ts";
import { REVISION_SCHEMA, applyRevision, checkFindings } from "./revision.ts";
import type { Finding, Revision } from "./revision.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "./step.ts";
import type { PrepareOptions, Prepared, WriterMeta } from "./step.ts";

export const CV = "writer-cv";
export const CV_REVISION = "writer-cv-revision";

interface RevisionMeta extends WriterMeta {
  /** Hash of the CV the findings are about. */
  cv: string;
  findings: Finding[];
}

const newStep = (instructions?: string) => writerStep<WriterMeta, CvDraft>("cv", DRAFT_SCHEMAS.cv, instructions);
const revisionStep = (instructions?: string) => writerStep<RevisionMeta, Revision>("cv-revision", REVISION_SCHEMA, instructions);

/** The merged requirements with their match and the vacancies' terms for each, in one list. */
function requirementsInput(requirements: GroupRequirements, match: GroupMatch, says: Map<string, string | null>): object {
  const asked = (count: number): string => `${count} of ${requirements.vacancy_count}`;
  const matchOf = new Map(match.matches.map((entry) => [entry.requirement_id, entry]));
  const terms = (id: string): string[] => requirements.keywords.filter(({ requirement_ids }) => requirement_ids?.includes(id)).map(({ term }) => term);
  const values = (list: { value: string; vacancy_ids: string[] }[] | null): string[] | null =>
    list && [...list].sort((a, b) => b.vacancy_ids.length - a.vacancy_ids.length).map(({ value }) => value);
  return {
    target_title: requirements.target_title,
    seniority: requirements.seniority,
    technical_role: requirements.technical_role,
    ai_role: requirements.ai_role,
    problems: requirements.problems?.map(({ text }) => text) ?? null,
    requirements: requirements.requirements.map(({ id, text, kind, priority, vacancy_count }) => {
      const { status, units, missing } = matchOf.get(id) ?? { status: "gap", units: null, missing: null };
      return { id, text, kind, priority, asked_by: asked(vacancy_count), terms: terms(id), status, units, missing, ...(says.get(id) ? { candidate_says: says.get(id) } : {}) };
    }),
    other_terms: requirements.keywords.filter(({ requirement_ids }) => !requirement_ids).map(({ term }) => term),
    responsibilities: values(requirements.responsibilities),
    areas_of_work: values(requirements.areas_of_work),
    industries: values(requirements.industries),
    market_types: values(requirements.market_types),
    languages: requirements.languages?.map(({ name, level }) => ({ name, level })) ?? null,
  };
}

export interface PrepareCvOptions extends PrepareOptions {
  /** Units of the profile the selection left out and the writer needs. */
  also?: string[];
  /** Rewrites only the named places of the current CV. */
  findings?: unknown;
}

export async function prepareCv(root: string, groupId: string, { also = [], findings, now }: PrepareCvOptions = {}): Promise<Prepared> {
  // Asked first, so that no text is written that cannot be saved.
  const status = groupStatus(root, groupId);
  for (const name of ["requirements", "match", "confirmation"] as const) {
    const { state, reasons } = status[name];
    if (state !== "current") throw new StorageError("not_ready", `${name}.json is ${state}${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}`);
  }
  const inputs = stepInputs(root, "cv", groupId);
  const requirements = readRequirements(root, groupId) as GroupRequirements;
  const match = readMatch(root, groupId) as GroupMatch;
  const profile = readProfile(root) as CandidateProfile;
  const refs = profileUnits(profile).map(({ ref }) => ref);
  const unknown = also.filter((ref) => !refs.includes(ref));
  if (unknown.length > 0) throw new StorageError("not_found", `The profile has no unit ${unknown.join(", ")}`);

  const says = new Map(
    (readConfirmation(root, groupId)?.items ?? [])
      .filter(({ item, decision }) => item.startsWith("requirements/") && decision === "corrected")
      .map(({ item, answer }) => [item.replace("requirements/", ""), answer]),
  );
  const files = [
    jsonInput("requirements.json", "what the vacancies ask for, and what of the profile shows it.", requirementsInput(requirements, match, says)),
    jsonInput("profile.json", "the facts of the candidate's profile that this CV can need.", {
      ...selectProfile(profile, { requirements, match, also, notes: skillNotes(root) }),
      computed: facts(profile, now),
    }),
  ];
  const time = now ? { now } : {};
  if (findings === undefined) {
    return prepareWriterStep(root, newStep(buildInstructions("cv", ["new"])), { ...time, meta: { id: groupId, inputs }, inputs: files });
  }
  if (status.cv.state !== "current") throw new StorageError("not_ready", `cv.json is ${status.cv.state}: write it again instead`);
  const cv = readCv(root, groupId) as TailoredCv;
  const checked = checkFindings(findings, cv);
  return prepareWriterStep(root, revisionStep(buildInstructions("cv", ["revision"])), {
    ...time,
    meta: { id: groupId, inputs, cv: hashOf(cvDraft(cv)), findings: checked },
    inputs: [
      jsonInput("cv.json", "the current CV.", cvDraft(cv)),
      jsonInput("findings.json", "the places to fix.", checked),
      ...files,
    ],
  });
}

export async function acceptCv(root: string, dir: string): Promise<TailoredCv> {
  const { meta, output, save } = await acceptWriterStep(newStep(), dir);
  return saveCv(root, meta.id, output, save);
}

export interface RevisedCv {
  cv: TailoredCv;
  /** Findings that need a fact the profile does not have: questions for the candidate. */
  unchanged: { place: string; reason: string }[];
}

export async function acceptCvRevision(root: string, dir: string): Promise<RevisedCv> {
  const { meta, output, save } = await acceptWriterStep(revisionStep(), dir);
  const cv = readCv(root, meta.id);
  if (!cv || hashOf(cvDraft(cv)) !== meta.cv) throw new StorageError("not_ready", "cv.json has changed since the step was prepared: prepare it again");
  const draft = applyRevision(cv, meta.findings, output);
  return { cv: output.changes.length > 0 ? saveCv(root, meta.id, draft, { ...save, revision: true }) : cv, unchanged: output.unchanged ?? [] };
}
