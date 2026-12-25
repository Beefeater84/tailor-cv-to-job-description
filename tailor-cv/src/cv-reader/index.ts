// CV reader: a source CV → the candidate profile and a coverage report.
export { COVERAGE_VERSION, buildCoverage, estimateSize } from "./coverage.ts";
export type {
  BlockCoverage,
  BlockId,
  CoverageInput,
  CoverageReport,
  ExtractedBy,
  FieldGap,
  SourceCoverage,
  UnmappedText,
} from "./coverage.ts";
export { INDEX_CV_READER, IndexCvFormatError, readIndexCv } from "./index-cv/index.ts";
export type { ReadCv } from "./index-cv/index.ts";
export { loadText } from "./source.ts";
