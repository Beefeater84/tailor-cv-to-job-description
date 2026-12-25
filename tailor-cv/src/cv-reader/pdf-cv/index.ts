// PDF CV reader: the text of a PDF, the step the connected agent runs on it, and the check of what it returns.
import { acceptStep, prepareStep, StepRejectedError } from "../../agent-step/index.ts";
import type { AgentStep } from "../../agent-step/index.ts";
import { validateProfile } from "../../contract/index.ts";
import type { CandidateProfile, ProfileSource } from "../../contract/index.ts";
import { buildCoverage, estimateSize } from "../coverage.ts";
import type { CoverageReport } from "../coverage.ts";
import { buildInstructions, OUTPUT_SCHEMA } from "./blocks.ts";
import type { ExtractedCv } from "./blocks.ts";
import type { HiddenText } from "./hidden-text.ts";
import { extractPdfText } from "./pdf-text.ts";
import { buildProfile, referenceViolations } from "./profile.ts";

export { PdfTextError } from "./pdf-text.ts";

/** Changes when the same source gives another profile, or the agent gets another task. */
export const PDF_CV_READER = { name: "pdf-cv", version: "1.1.0" };

const TEXT_FILE = "cv.txt";

interface PdfCvMeta {
  /** Where the PDF is. */
  location: string;
  /** Warnings of the text extraction, for the coverage report. */
  warnings: string[];
  /** Text a reader of the PDF does not see. */
  hidden: HiddenText[];
}

export interface ReadPdfCv {
  profile: CandidateProfile;
  coverage: CoverageReport;
}

const STEP: AgentStep<PdfCvMeta, ExtractedCv, ReadPdfCv> = {
  ...PDF_CV_READER,
  instructions: buildInstructions(),
  outputSchema: OUTPUT_SCHEMA,
  verify(cv, { meta, inputs, preparedAt, agent }) {
    const violations = referenceViolations(cv);
    if (violations.length > 0) throw new StepRejectedError(violations);

    const text = inputs[TEXT_FILE] ?? "";
    const source: ProfileSource = { id: "src-pdf-cv", kind: "file", location: meta.location, read_at: preparedAt };
    const { profile, unmapped, dropped, warnings } = buildProfile(cv, {
      text,
      source,
      updatedAt: preparedAt,
      hidden: meta.hidden,
    });
    validateProfile(profile);
    const coverage = buildCoverage({
      profile,
      reader: PDF_CV_READER,
      source: { ...source, source_updated: null, ...estimateSize(text) },
      extractedBy: "llm",
      agent,
      unmapped,
      dropped,
      warnings: [...meta.warnings, ...warnings],
    });
    if (coverage.blocks.every((block) => block.status === "missing")) {
      throw new StepRejectedError([
        "/output: no fact about the candidate is left",
        ...dropped.map(({ place, reason }) => `/output${place}: ${reason}`),
      ]);
    }
    return { profile, coverage };
  },
};

/** Reads the text of a PDF and writes the work folder for the agent. Throws PdfTextError when the file has no usable text. */
export async function preparePdfCv(
  bytes: Uint8Array,
  options: { location: string; dir: string; preparedAt: string },
): Promise<{ pages: number; characters: number; warnings: string[] }> {
  const { text, pages, warnings, hidden } = await extractPdfText(bytes);
  await prepareStep(STEP, {
    dir: options.dir,
    inputs: [{ file: TEXT_FILE, description: "the text of the candidate's CV.", untrusted: true, content: text }],
    meta: { location: options.location, warnings, hidden },
    preparedAt: options.preparedAt,
  });
  return { pages, characters: text.length, warnings };
}

/** Checks the agent's result in a work folder. Throws StepRejectedError with everything the agent has to fix. */
export async function acceptPdfCv(dir: string): Promise<ReadPdfCv> {
  return acceptStep(STEP, dir);
}
