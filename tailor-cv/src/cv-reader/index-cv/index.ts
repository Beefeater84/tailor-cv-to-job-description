// Index CV reader: the text of `llms-full.txt` → a valid candidate profile and a coverage report. No LLM.
import { validateProfile } from "../../contract/index.ts";
import type { CandidateProfile, ProfileSource } from "../../contract/index.ts";
import { buildCoverage, estimateSize } from "../coverage.ts";
import type { CoverageReport } from "../coverage.ts";
import { normalizeText, readDocument } from "./document.ts";
import { mapDocument } from "./profile.ts";

export { IndexCvFormatError } from "./document.ts";

/** Changes when the same source gives another profile. */
export const INDEX_CV_READER = { name: "index-cv", version: "1.0.0" };

export interface ReadCv {
  profile: CandidateProfile;
  coverage: CoverageReport;
}

/**
 * Reads the text of an index CV. The result depends only on the arguments. Throws IndexCvFormatError when the text is
 * not an index CV, and ProfileError when the profile breaks the contract.
 */
export function readIndexCv(text: string, options: { location: string | null; readAt: string }): ReadCv {
  const source: ProfileSource = {
    id: "src-index-cv",
    kind: "index_cv",
    location: options.location,
    read_at: options.readAt,
  };
  const document = readDocument(text);
  const { profile, unmapped, warnings } = mapDocument(document, source);
  validateProfile(profile);
  const coverage = buildCoverage({
    profile,
    reader: INDEX_CV_READER,
    source: { ...source, source_updated: document.updated, ...estimateSize(normalizeText(text)) },
    extractedBy: "rule",
    agent: null,
    unmapped,
    dropped: [],
    warnings,
  });
  return { profile, coverage };
}
