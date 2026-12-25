// From the bytes of cv.json to the PDF and its report. No file is written here.
import { parseCv } from "./cv.ts";
import { layoutCv } from "./layout.ts";
import { readPdf } from "./pdf-content.ts";
import { printHtml, setMetadata } from "./print.ts";
import { buildReport, reportViolations } from "./report.ts";
import type { PdfReport } from "./report.ts";
import { renderHtml } from "./template.ts";

/** The approved design sample is one page; the writing rules set no limit. */
export const DEFAULT_MAX_PAGES = 1;

export interface CreateOptions {
  /** The file name for messages. */
  name?: string;
  maxPages?: number;
  createdAt?: string;
}

const oneLine = (text: string): string => text.toWellFormed().replace(/\p{C}/gu, "").replace(/\s+/gu, " ").trim();

export async function createPdf(
  cvJson: Uint8Array,
  { name = "cv.json", maxPages = DEFAULT_MAX_PAGES, createdAt = new Date().toISOString() }: CreateOptions = {},
): Promise<{ pdf: Uint8Array; report: PdfReport }> {
  const source = parseCv(cvJson, name);
  const rows = layoutCv(source.cv);
  const author = oneLine(source.cv.header.name);
  const title = `${author} - ${oneLine(source.cv.header.title.text)}`;
  const pdf = await setMetadata(await printHtml(renderHtml(rows, title)), { title, author });
  const report = buildReport({ source, rows, pdf, content: await readPdf(pdf), maxPages, createdAt });
  const violations = reportViolations(report);
  if (violations.length > 0) throw new Error(`The report breaks its own contract:\n${violations.join("\n")}`);
  return { pdf, report };
}
