// pdf-creator CLI. Run with `npm run pdf -- <cv.json> <folder>`.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPdf, DEFAULT_MAX_PAGES } from "./create.ts";
import { PdfCreatorError } from "./errors.ts";
import { writeFiles } from "./files.ts";
import type { PdfReport } from "./report.ts";

const USAGE = `Usage: npm run pdf -- <cv.json> <folder> [--max-pages <n>]
  Writes CV.pdf and pdf-report.json into the folder.
  --max-pages   pages the CV may take, from 1 to 9 (default ${DEFAULT_MAX_PAGES}). A longer CV is printed whole and reported.`;

/** LAYOUT-03. */
const MAX_BYTES = 2_500_000;

class UsageError extends Error {}

function parse(args: string[]): { input: string; out: string; maxPages: number } {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { "max-pages": { type: "string", default: String(DEFAULT_MAX_PAGES) } } });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const [input, out, ...rest] = parsed.positionals;
  if (!input || !out || rest.length > 0) throw new UsageError("Give one cv.json and one output folder");
  const limit = parsed.values["max-pages"];
  if (!/^[1-9]$/.test(limit)) throw new UsageError("--max-pages needs a number from 1 to 9");
  return { input: resolve(input), out: resolve(out), maxPages: Number(limit) };
}

/** What a person should look at, in words. */
function warnings({ pdf, page_limit, text, hidden_text, page_breaks }: PdfReport): string[] {
  const { excess } = page_limit;
  return [
    ...(excess
      ? [`the CV does not fit: ${pdf.page_count} pages, ${page_limit.max_pages} allowed. Over the limit: ${excess.lines} lines, ${excess.words} words, ${excess.height_mm} mm`]
      : []),
    ...(pdf.size_bytes >= MAX_BYTES ? [`the file has ${pdf.size_bytes} bytes, the limit is 2.5 MB`] : []),
    ...(text.differences ?? []).map(({ expected, found }) => `the text of the PDF differs: expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}`),
    ...(text.unlinked ?? []).map((link) => `printed without a link, only http, https, mailto and tel are allowed: ${link.text}`),
    ...(pdf.fonts ?? []).filter(({ embedded }) => !embedded).map(({ name }) => `the font ${name} is not embedded`),
    ...(hidden_text.in_pdf ?? []).map(({ page, reason, text: hidden }) => `hidden text on page ${page} (${reason}): ${hidden}`),
    ...(hidden_text.invisible_characters ?? []).map(({ path, character, count }) => `invisible character ${character} (${count}) in ${path}`),
    ...(page_breaks.stranded_headings ?? []).map((heading) => `heading at the end of page ${heading.page}: ${heading.text}`),
    ...(page_breaks.last_page.nearly_empty ? [`the last page is nearly empty: ${page_breaks.last_page.lines} lines`] : []),
  ];
}

async function main(args: string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const { input, out, maxPages } = parse(args);
  const bytes = await readFile(input).catch((error: NodeJS.ErrnoException) => {
    throw new PdfCreatorError(`Cannot read ${input}: ${error.code ?? error.message}`);
  });
  const { pdf, report } = await createPdf(bytes, { name: input, maxPages });
  const [pdfPath, reportPath] = [join(out, "CV.pdf"), join(out, "pdf-report.json")];
  // The report names the hash of its PDF, so a pair broken between the two renames can be recognised.
  await writeFiles([
    { path: pdfPath, data: pdf },
    { path: reportPath, data: `${JSON.stringify(report, null, 2)}\n` },
  ]);
  for (const warning of warnings(report)) console.error(`warning: ${warning}`);
  console.log(pdfPath);
  console.log(reportPath);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    if (error instanceof UsageError) console.error(USAGE);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  },
);
