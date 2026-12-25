// Step 4, per group: the match and the facts it needs -> cv.json. Also the rewriting of named places.
import { DRAFT_SCHEMAS, cvDraft, profileUnits } from "../contract/index.ts";
import type { CandidateProfile, CvDraft, CvReport, GroupMatch, GroupRequirements, TailoredCv } from "../contract/index.ts";
import { selectProfile } from "../profile/view.ts";
import {
  StorageError,
  groupStatus,
  hashOf,
  readConfirmation,
  readCv,
  readMatch,
  readProfile,
  readReport,
  readRequirements,
  saveCv,
  stepInputs,
} from "../storage/index.ts";
import { nextRepair } from "../validator/repairs.ts";
import { recordRevision } from "../validator/rounds.ts";
import { prepareCheck } from "../validator/steps.ts";
import type { RevisionSource } from "../validator/rounds.ts";
import { candidateSays, requirementsInput } from "./inputs.ts";
import { facts, skillNotes } from "./match.ts";
import { buildInstructions } from "./prompt.ts";
import { REVISION_SCHEMA, applyRevision, checkFindings } from "./revision.ts";
import type { Finding, Revision, Unchanged } from "./revision.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "./step.ts";
import type { PrepareOptions, Prepared, WriterMeta } from "./step.ts";

export const CV = "writer-cv";
export const CV_REVISION = "writer-cv-revision";

interface RevisionMeta extends WriterMeta {
  /** Hash of the CV the findings are about. */
  cv: string;
  findings: Finding[];
  /** Who wants the changes: the validator, the validator after the PDF, or the candidate. */
  source: RevisionSource;
}

const newStep = (instructions?: string) => writerStep<WriterMeta, CvDraft>("cv", DRAFT_SCHEMAS.cv, instructions);
const revisionStep = (instructions?: string) => writerStep<RevisionMeta, Revision>("cv-revision", REVISION_SCHEMA, instructions);

export interface PrepareCvOptions extends PrepareOptions {
  /** Units of the profile the selection left out and the writer needs. */
  also?: string[];
  /** Rewrites only the named places of the current CV. */
  findings?: unknown;
  /** Rewrites what the report sends back to the writer. */
  fromReport?: boolean;
}

export async function prepareCv(root: string, groupId: string, { also = [], findings, fromReport = false, now }: PrepareCvOptions = {}): Promise<Prepared> {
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

  const says = candidateSays(readConfirmation(root, groupId));
  const files = [
    jsonInput("requirements.json", "what the vacancies ask for, and what of the profile shows it.", requirementsInput(requirements, match, says)),
    jsonInput("profile.json", "the facts of the candidate's profile that this CV can need.", {
      ...selectProfile(profile, { requirements, match, also, notes: skillNotes(root) }),
      computed: facts(profile, now),
    }),
  ];
  const time = now ? { now } : {};
  if (findings === undefined && !fromReport) {
    return prepareWriterStep(root, newStep(buildInstructions("cv", ["new"])), { ...time, meta: { id: groupId, inputs }, inputs: files });
  }
  if (status.cv.state !== "current") throw new StorageError("not_ready", `cv.json is ${status.cv.state}: write it again instead`);
  const cv = readCv(root, groupId) as TailoredCv;
  let source: RevisionSource = "candidate";
  let wanted = findings;
  if (fromReport) {
    if (status.report.state !== "current") throw new StorageError("not_ready", `report.json is ${status.report.state}: run cv:check first`);
    const repair = nextRepair(readReport(root, groupId) as CvReport, cvDraft(cv));
    if (repair.step !== "rewrite") throw new StorageError("not_ready", `The report sends nothing back to the writer; next is "${repair.step}"`);
    source = repair.after_pdf ? "pdf" : "validator";
    wanted = repair.findings;
  }
  const checked = checkFindings(wanted, cv).map((finding, i) => ({ ...finding, id: `f${i + 1}` }));
  return prepareWriterStep(root, revisionStep(buildInstructions("cv", ["revision"])), {
    ...time,
    meta: { id: groupId, inputs, cv: hashOf(cvDraft(cv)), findings: checked, source },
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
  unchanged: Unchanged[];
}

export async function acceptCvRevision(root: string, dir: string): Promise<RevisedCv> {
  const { meta, output, save } = await acceptWriterStep(revisionStep(), dir);
  const cv = readCv(root, meta.id);
  if (!cv || hashOf(cvDraft(cv)) !== meta.cv) throw new StorageError("not_ready", "cv.json has changed since the step was prepared: prepare it again");
  const draft = applyRevision(cv, meta.findings, output);
  const changed = output.changes.length > 0;
  const saved = changed ? saveCv(root, meta.id, draft, { ...save, revision: true }) : cv;
  recordRevision(root, meta.id, { source: meta.source, findings: meta.findings, unchanged: output.unchanged ?? [], changed, before: cvDraft(cv) });
  // With an unchanged CV the report only has to take in the answers of the writer, which needs no agent.
  if (!changed && meta.source !== "candidate" && groupStatus(root, meta.id).report.state === "current") await prepareCheck(root, meta.id);
  return { cv: saved, unchanged: output.unchanged ?? [] };
}
