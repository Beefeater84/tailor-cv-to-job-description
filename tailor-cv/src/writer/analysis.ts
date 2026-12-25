// Step 1, per vacancy: the text of the vacancy -> analysis.json.
import { DRAFT_SCHEMAS } from "../contract/index.ts";
import type { AnalysisDraft, VacancyAnalysis } from "../contract/index.ts";
import { StorageError, analysisStatus, readAnalysis, readUnlessBroken, readVacancy, saveAnalysis, stepInputs } from "../storage/index.ts";
import { buildInstructions } from "./prompt.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "./step.ts";
import type { ByCode, PrepareOptions, Prepared, WriterMeta } from "./step.ts";

export const ANALYSIS = "writer-analysis";

const step = (instructions?: string) => writerStep<WriterMeta, AnalysisDraft>("analysis", DRAFT_SCHEMAS.analysis, instructions);

/** `again`: analyse a vacancy whose analysis is current once more. */
export async function prepareAnalysis(
  root: string,
  vacancyId: string,
  { again = false, ...options }: PrepareOptions & { again?: boolean } = {},
): Promise<Prepared | ByCode> {
  const vacancy = readVacancy(root, vacancyId);
  if (!vacancy) throw new StorageError("not_found", `Vacancy not found: ${vacancyId}`);
  if (!again && analysisStatus(root, vacancyId).state === "current") {
    return { state: "done", how: "the analysis is current; it is used in every group", changes: [] };
  }
  const { title, company, company_description, tags, description } = vacancy;
  const previous = readUnlessBroken(() => readAnalysis(root, vacancyId));
  const old = previous && {
    requirements: previous.requirements.map(({ id, text }) => ({ id, text })),
    responsibilities: previous.responsibilities?.map(({ id, text }) => ({ id, text })) ?? null,
    problems: previous.problems?.map(({ id, text }) => ({ id, text })) ?? null,
    // A skipped problem is in no list, but its id is known to the answer.
    answered: previous.review?.map(({ item, decision, proposed }) => ({ item, decision, proposed })) ?? null,
  };
  return prepareWriterStep(root, step(buildInstructions("analysis", old ? ["previous"] : [])), {
    ...options,
    meta: { id: vacancyId, inputs: stepInputs(root, "analysis", vacancyId) },
    inputs: [
      { file: "description.md", description: "the text of the vacancy.", untrusted: true, content: `${description}\n` },
      jsonInput("vacancy.json", "the other fields of the page.", { title, company, company_description, tags }),
      ...(old ? [jsonInput("previous.json", "the analysis made before, and what the candidate has answered.", old)] : []),
    ],
  });
}

export async function acceptAnalysis(root: string, dir: string): Promise<VacancyAnalysis> {
  const { meta, output, save } = await acceptWriterStep(step(), dir);
  return saveAnalysis(root, meta.id, output, save);
}
