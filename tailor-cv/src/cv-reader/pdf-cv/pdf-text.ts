// Extracts the text of a PDF in reading order. No OCR: a file without a text layer is an error.
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TextItem } from "pdfjs-dist/types/src/display/api.js";
import { normalizeText } from "./backing.ts";
import { isDateLine } from "./dates.ts";
import { findHiddenText } from "./hidden-text.ts";
import type { HiddenText } from "./hidden-text.ts";

/** The file cannot be read as a CV. The message is for the user. */
export class PdfTextError extends Error {
  override name = "PdfTextError";
}

export interface PdfText {
  /** Pages are separated by an empty line; the addresses of links come last. */
  text: string;
  pages: number;
  warnings: string[];
  /** Text a reader of the PDF does not see. It is in `text` too. */
  hidden: HiddenText[];
}

/** A CV of ten full pages is about 30,000 characters. More than twice that is another document. */
export const MAX_CHARACTERS = 60_000;
/** Less text than this in the whole file is a page number or a stamp on a scan, not a CV. */
const MIN_CHARACTERS = 50;
/** More unreadable characters than this share means that the fonts do not say which letters they show. */
const MAX_UNREADABLE = 0.1;

// pdf.js wants a trailing "/" on Windows too. The maps are for Asian fonts.
const CMAPS = fileURLToPath(new URL("./cmaps/", import.meta.resolve("pdfjs-dist/package.json"))).replaceAll("\\", "/");

/** A run of text on one baseline. Coordinates are in points, `y` grows upwards. */
export interface Segment {
  text: string;
  x0: number;
  x1: number;
  y: number;
  height: number;
}

export async function extractPdfText(bytes: Uint8Array): Promise<PdfText> {
  // pdf.js takes over the buffer, so it gets a copy.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, cMapUrl: CMAPS, cMapPacked: true });
  try {
    const document = await task.promise;
    const pages: string[] = [];
    const links = new Set<string>();
    const empty: number[] = [];
    const reordered: number[] = [];
    const apart: number[] = [];
    const hidden: HiddenText[] = [];
    const drawn = { all: 0, hidden: 0 };
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const read = orderText(toSegments(items.filter((item) => "str" in item)));
      if (read.text === "") empty.push(number);
      else pages.push(read.text);
      if (read.reordered) reordered.push(number);
      if (read.datesApart) apart.push(number);
      const length = pages.reduce((sum, text) => sum + text.length, 0);
      if (length > MAX_CHARACTERS) {
        throw new PdfTextError(
          `The text is over the limit of ${MAX_CHARACTERS} characters: ${length} in the first ${number} of ${document.numPages} pages. Is this file a CV? Give a shorter one.`,
        );
      }
      const found = findHiddenText(await page.getOperatorList());
      hidden.push(...found.hidden);
      drawn.all += found.characters;
      drawn.hidden += found.hidden.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0);
      for (const { url } of (await page.getAnnotations()) as { url?: string }[]) if (url) links.add(url);
    }

    const body = pages.join("\n\n");
    const characters = body.replace(/\s/g, "").length;
    if (characters < MIN_CHARACTERS) {
      throw new PdfTextError(
        `The PDF has no text layer (${characters} characters in ${document.numPages} pages). It is probably a scan or an image; reading images (OCR) is not supported. Export the CV as a PDF from the program it was written in.`,
      );
    }
    const unreadable = body.match(/[\p{Co}\p{Cc}\uFFFD]/gu)?.filter((character) => character !== "\n").length ?? 0;
    if (unreadable / characters > MAX_UNREADABLE) {
      throw new PdfTextError("The text of the PDF is not readable: its fonts do not say which letters they show. Export the CV again with another program.");
    }

    // The text layer of a scan is invisible as a whole: that is how programs for text recognition write it.
    const layer = drawn.hidden > drawn.all / 2;
    const list = (numbers: number[]): string => numbers.join(", ");
    return {
      text: `${[body, ...(links.size > 0 ? [`Links in the file:\n${[...links].join("\n")}`] : [])].join("\n\n")}\n`,
      pages: document.numPages,
      hidden: layer ? [] : hidden,
      warnings: [
        ...(empty.length > 0 ? [`No text on page ${list(empty)}: an image there is not read`] : []),
        ...(reordered.length > 0
          ? [`Page ${list(reordered)}: the file mixes two columns line by line, the text was put in order by position`]
          : []),
        ...(apart.length > 0
          ? [`Page ${list(apart)}: dates stand apart from the lines they belong to, check the dates of every job`]
          : []),
        ...(layer ? ["Most of the text is not visible in the PDF. It may be a scan with recognised text: check it for mistakes"] : []),
        ...(layer ? [] : hidden.map(({ reason, text }) => `The PDF has ${reason}: ${JSON.stringify(text)}`)),
      ],
    };
  } catch (error) {
    if (error instanceof PdfTextError) throw error;
    if (error instanceof Error && error.name === "PasswordException") {
      throw new PdfTextError("The PDF is protected with a password. Save a copy without the password.", { cause: error });
    }
    throw new PdfTextError(
      `The file cannot be read as a PDF, it may be damaged: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  } finally {
    await task.destroy();
  }
}

/** Joins the pieces pdf.js gives, in the order of the file, into runs without a wide gap. */
function toSegments(items: TextItem[]): Segment[] {
  const segments: Segment[] = [];
  let open = false;
  for (const { str, transform, width, height, hasEOL } of items) {
    const [x, y] = [Number(transform[4]), Number(transform[5])];
    const last = segments.at(-1);
    if (str.trim() !== "") {
      const size = Math.max(height, 1);
      const gap = last ? x - last.x1 : 0;
      const near = last && Math.abs(last.y - y) < size / 2 && gap > -size && gap < size * 1.5;
      if (open && near) {
        // A piece of only spaces was skipped: its width is in the gap.
        const space = gap > size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(str) ? " " : "";
        last.text += space + str;
        last.x1 = x + width;
        last.height = Math.max(last.height, height);
      } else {
        segments.push({ text: str, x0: x, x1: x + width, y, height: size });
      }
      open = true;
    }
    if (hasEOL) open = false;
  }
  return segments.map((segment) => ({ ...segment, text: segment.text.replace(/\s+/g, " ").trim() }));
}

const sameLine = (a: Segment, b: Segment): boolean => Math.abs(a.y - b.y) < Math.min(a.height, b.height) / 2;

/**
 * The text of a page. The order of the file is the reading order in PDFs made by browsers and word processors, for one
 * column and for two. Only when a file mixes two columns line by line is the text ordered by position.
 */
export function orderText(segments: Segment[]): { text: string; reordered: boolean; datesApart: boolean } {
  const mixed = findMixedColumns(segments);
  let ordered = segments;
  if (mixed) {
    const byLine = (a: Segment, b: Segment): number => (sameLine(a, b) ? a.x0 - b.x0 : b.y - a.y);
    const inColumns = new Set([...mixed.left, ...mixed.right]);
    const top = Math.max(...[...inColumns].map((segment) => segment.y));
    const rest = segments.filter((segment) => !inColumns.has(segment));
    ordered = [
      ...rest.filter((segment) => segment.y > top),
      ...mixed.left.sort(byLine),
      ...mixed.right.sort(byLine),
      ...rest.filter((segment) => segment.y <= top),
    ];
  }
  let text = "";
  ordered.forEach((segment, i) => {
    const previous = ordered[i - 1];
    const joined = previous && sameLine(previous, segment) && segment.x0 >= previous.x1 - 1;
    text += `${previous ? (joined ? " " : "\n") : ""}${segment.text}`;
  });
  return { text, reordered: mixed !== null, datesApart: areDatesApart(ordered) };
}

/**
 * Whether dates are read as a column of their own: one under another, or with one line (a place) between them while the
 * text beside them comes elsewhere. One such date may be a coincidence.
 */
function areDatesApart(ordered: Segment[]): boolean {
  const isDate = ordered.map((segment) => isDateLine(normalizeText(segment.text)));
  const apart = ordered.filter((segment, i) => {
    if (!isDate[i]) return false;
    const neighbours = [ordered[i - 1], ordered[i + 1]].filter((other) => other !== undefined);
    if (neighbours.some((other) => sameLine(segment, other))) return false;
    if (isDate[i - 1] || isDate[i + 1]) return true;
    return (isDate[i - 2] || isDate[i + 2]) && ordered.some((other) => other !== segment && sameLine(segment, other));
  });
  return apart.length >= 2;
}

/** Lines a column needs on its own, with nothing next to them in the other column. */
const MIN_OWN_LINES = 3;
/** A page of a CV has a few hundred lines; the search below is too slow for a page made of thousands of pieces. */
const MAX_SEGMENTS = 1000;
/** Jumps between the columns above which they are mixed. A file that keeps columns whole has one or two. */
const MAX_JUMPS = 5;

/**
 * Two columns the file gives mixed line by line; null when there are none. Dates or labels beside the lines they belong
 * to are not a column: every one of them shares its line with text on the other side.
 */
function findMixedColumns(segments: Segment[]): { left: Segment[]; right: Segment[] } | null {
  if (segments.length > MAX_SEGMENTS) return null;
  let best: { left: Segment[]; right: Segment[] } | null = null;
  // The space between two columns ends where a line of the right one starts.
  for (const edge of new Set(segments.map((segment) => segment.x0))) {
    const crossing = segments.filter((segment) => segment.x0 < edge && segment.x1 > edge - 1).map((segment) => segment.y);
    const limits = [Infinity, ...crossing.sort((a, b) => b - a), -Infinity];
    limits.slice(1).forEach((bottom, i) => {
      const band = segments.filter((segment) => segment.y < (limits[i] ?? Infinity) && segment.y > bottom);
      const left = band.filter((segment) => segment.x1 <= edge - 1);
      const right = band.filter((segment) => segment.x0 >= edge);
      const alone = (own: Segment[], other: Segment[]): number =>
        own.filter((segment) => !other.some((neighbour) => sameLine(segment, neighbour))).length;
      const jumps = band.filter((segment, n) => {
        const previous = band[n - 1];
        return previous && segment.x0 >= edge !== previous.x0 >= edge;
      }).length;
      if (jumps <= MAX_JUMPS || alone(left, right) < MIN_OWN_LINES || alone(right, left) < MIN_OWN_LINES) return;
      if (!best || band.length > best.left.length + best.right.length) best = { left, right };
    });
  }
  return best;
}
