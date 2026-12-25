// `report.json` and the files it is about: the CV it judged, and the report of the PDF creator.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pdfReportSchema from "../../../pdf-creator/contract/pdf-report.schema.json" with { type: "json" };
import { ContractError, compileSchema, consumerSchema, validateReport } from "../contract/index.ts";
import type { CvReport, GroupConfirmation } from "../contract/index.ts";
import { groupDir, readJson, readUnlessBroken, replaceJson } from "./files.ts";
import { hashOf } from "./inputs.ts";
import { readConfirmation, readReport } from "./read.ts";

/** The part of `pdf-report.json` the validator uses. The contract is that of the PDF creator; no code is shared. */
export interface PdfReport {
  cv: { sha256: string };
  pdf: { sha256: string; size_bytes: number; image_count: number; fonts: { name: string; embedded: boolean }[] | null };
  page_limit: { max_pages: number; fits: boolean; excess: { pages: number; lines: number; words: number; height_mm: number; free_mm: number } | null };
  text: { matches_cv: boolean; differences: { expected: string; found: string }[] | null; smallest_font_pt: number | null };
  hidden_text: { in_pdf: { page: number; reason: string; text: string }[] | null };
  top_third: {
    height_mm: number;
    header: "whole" | "partly" | "none" | null;
    summary: "whole" | "partly" | "none" | null;
    latest_job: { path: string; page: number; top_mm: number } | null;
  };
  texts: { path: string; top_mm: number | null; lines: number | null }[];
}

const pdfReportCheck = compileSchema(consumerSchema(pdfReportSchema));

function fileHash(path: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** SHA-256 of the bytes of `cv.json`, as `pdf-report.json` records it; null without a CV. */
export function cvFileHash(root: string, groupId: string): string | null {
  return fileHash(join(groupDir(root, groupId), "cv.json"));
}

/** The report of the PDF made from the current `cv.json`. null when there is none, or it is about other files. */
export function readPdfReport(root: string, groupId: string): PdfReport | null {
  const dir = groupDir(root, groupId);
  const report = readUnlessBroken(() =>
    readJson(join(dir, "pdf-report.json"), (value) => {
      const violations = pdfReportCheck(value);
      if (violations.length > 0) throw new ContractError("PDF report", violations);
      return value as PdfReport;
    }),
  );
  if (!report || report.cv.sha256 !== cvFileHash(root, groupId)) return null;
  return report.pdf.sha256 === fileHash(join(dir, "CV.pdf")) ? report : null;
}

/** Hash of what the candidate was asked about the profile: an answer or a skip changes "not asked" in the report. */
export function questionsHash(confirmation: GroupConfirmation | null): string {
  return hashOf(confirmation?.profile_questions ?? null);
}

export function saveReport(root: string, report: CvReport): CvReport {
  const path = join(groupDir(root, report.group_id), "report.json");
  validateReport(report);
  replaceJson(path, report, readUnlessBroken(() => [readReport(root, report.group_id)]) === null);
  return report;
}

/** A PDF that is gone or replaced takes its checks with it. */
function pdfChange(checked: string | null, now: string | null): string[] {
  if (checked === now) return [];
  return [now === null ? "the PDF it is about is gone or has changed" : "there is a new PDF"];
}

/** Why a report is not about the current files, in words. Empty when it is current. */
export function reportChanges(root: string, report: CvReport): string[] {
  return [
    ...(report.cv_sha256 === cvFileHash(root, report.group_id) ? [] : ["cv.json changed"]),
    ...(report.edits ? ["the edits of the humanizer are not checked"] : []),
    ...(report.questions_sha256 === questionsHash(readUnlessBroken(() => readConfirmation(root, report.group_id))) ? [] : ["the candidate was asked more"]),
    ...pdfChange(report.pdf_sha256, readPdfReport(root, report.group_id)?.pdf.sha256 ?? null),
  ];
}
