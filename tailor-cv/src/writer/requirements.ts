// Step 2, per group: the analyses -> requirements.json. Code does it when there is nothing to decide.
import { DRAFT_SCHEMAS, requirementsDraft } from "../contract/index.ts";
import type { GroupRequirements, RequirementsDraft, VacancyAnalysis } from "../contract/index.ts";
import { IdAllocator } from "../profile/ids.ts";
import {
  StorageError,
  groupStatus,
  readAnalysis,
  readConfirmation,
  readGroup,
  readRequirements,
  readUnlessBroken,
  refreshRequirements,
  requirementChanges,
  saveRequirements,
  stepInputs,
} from "../storage/index.ts";
import { buildInstructions } from "./prompt.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "./step.ts";
import type { ByCode, PrepareOptions, Prepared, WriterMeta } from "./step.ts";

export const REQUIREMENTS = "writer-requirements";

const step = (instructions?: string) => writerStep<WriterMeta, RequirementsDraft>("requirements", DRAFT_SCHEMAS.requirements, instructions);

/** The merge of one vacancy: each requirement on its own, under the ids of the merge before when it had one. */
export function mergeOneVacancy(analysis: VacancyAnalysis, previous: GroupRequirements | null): RequirementsDraft {
  const { vacancy_id, title, seniority, requirements, problems } = analysis;
  const old = previous && requirementsDraft(previous);
  const ids = new IdAllocator([...(old?.requirements ?? []), ...(old?.problems ?? [])].map(({ id }) => id));
  const kept = (old?.requirements ?? [])
    .map((entry) => ({
      ...entry,
      members: entry.members.filter((m) => m.vacancy_id === vacancy_id && requirements.some(({ id }) => id === m.requirement_id)),
    }))
    .filter(({ members }) => members.length > 0);
  const placed = new Set(kept.flatMap(({ members }) => members.map((m) => m.requirement_id)));
  return {
    target_title: title?.value ?? old?.target_title ?? null,
    seniority: seniority?.value ?? null,
    requirements: [
      ...kept,
      ...requirements
        .filter(({ id }) => !placed.has(id))
        .map(({ id, text, kind }) => ({ id: ids.next("mreq", id.replace(/^req-/, "")), text, kind, members: [{ vacancy_id, requirement_id: id }] })),
    ],
    problems:
      problems?.map(({ id, text }) => ({
        id: old?.problems?.find(({ members }) => members.some((m) => m.vacancy_id === vacancy_id && m.problem_id === id))?.id ?? ids.next("mprob", id.replace(/^prob-/, "")),
        text,
        members: [{ vacancy_id, problem_id: id }],
      })) ?? null,
  };
}

/** `again`: ask a model although code could do it, for example after a correction of the merge by the candidate. */
export async function prepareRequirements(
  root: string,
  groupId: string,
  { again = false, ...options }: PrepareOptions & { again?: boolean } = {},
): Promise<Prepared | ByCode> {
  const status = groupStatus(root, groupId);
  const waiting = status.analyses.filter(({ state }) => state !== "current");
  if (waiting.length > 0) throw new StorageError("not_ready", `Analyse first: ${waiting.map(({ vacancy_id }) => vacancy_id).join(", ")}`);
  const inputs = stepInputs(root, "requirements", groupId);
  if (!again && status.requirements.state === "current") return { state: "done", how: "the merge is current", changes: [] };

  const analyses = (readGroup(root, groupId)?.vacancy_ids ?? []).map((id) => readAnalysis(root, id) as VacancyAnalysis);
  const previous = readUnlessBroken(() => readRequirements(root, groupId));
  const byCode = (how: string, file: GroupRequirements): ByCode => ({ state: "done", how, changes: requirementChanges(previous, file) });
  const [only] = analyses;
  if (!again && only && analyses.length === 1) {
    return byCode("one vacancy has nothing to merge", saveRequirements(root, groupId, mergeOneVacancy(only, previous), { ...options, expectedInputs: inputs }));
  }
  const placed = new Set(previous?.requirements.flatMap(({ members }) => members.map((m) => `${m.vacancy_id}/${m.requirement_id}`)));
  if (!again && previous && analyses.every((a) => a.requirements.every(({ id }) => placed.has(`${a.vacancy_id}/${id}`)))) {
    return byCode("every requirement already has its place, so it was only counted again", refreshRequirements(root, groupId, options));
  }

  const corrections = (readUnlessBroken(() => readConfirmation(root, groupId))?.items ?? [])
    .filter(({ item, decision, via }) => item.startsWith("requirements/") && decision === "corrected" && via === "candidate")
    .map(({ item, proposed, answer }) => ({ id: item.split("/")[1], text: proposed, candidate_says: answer }));
  const parts = [...(previous ? ["previous"] : []), ...(corrections.length > 0 ? ["corrections"] : [])];
  return prepareWriterStep(root, step(buildInstructions("requirements", parts)), {
    ...options,
    meta: { id: groupId, inputs },
    inputs: [
      jsonInput(
        "vacancies.json",
        "the requirements and problems of each vacancy.",
        analyses.map(({ vacancy_id, title, seniority, requirements, problems }) => ({
          vacancy_id,
          title: title?.value ?? null,
          seniority: seniority?.value ?? null,
          requirements: requirements.map(({ id, text, kind, priority }) => ({ id, text, kind, priority })),
          problems: problems?.map(({ id, text }) => ({ id, text })) ?? null,
        })),
      ),
      ...(previous ? [jsonInput("previous.json", "the merge made before.", requirementsDraft(previous))] : []),
      ...(corrections.length > 0 ? [jsonInput("corrections.json", "what the candidate said about the merge.", corrections)] : []),
    ],
  });
}

export async function acceptRequirements(root: string, dir: string): Promise<{ file: GroupRequirements; changes: string[] }> {
  const { meta, output, save } = await acceptWriterStep(step(), dir);
  const previous = readUnlessBroken(() => readRequirements(root, meta.id));
  const file = saveRequirements(root, meta.id, output, save);
  return { file, changes: requirementChanges(previous, file) };
}
