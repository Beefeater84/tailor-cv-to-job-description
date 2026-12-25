// Builds pdf-report.json: the facts about a finished PDF. It judges nothing; that is the work of the validator.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SchemaObject } from "ajv";
import { compareText } from "./compare.ts";
import type { Difference } from "./compare.ts";
import type { LoadedCv } from "./cv.ts";
import { unsafeLinks } from "./layout.ts";
import type { Row, RowKind, Span } from "./layout.ts";
import { characterCode, INVISIBLE } from "./pdf-content.ts";
import type { HiddenText, PdfChar, PdfContent } from "./pdf-content.ts";
import { compileSchema } from "./schema.ts";
import { PAGE } from "./template.ts";

export type TextKind = "section_heading" | "entry_heading" | "text";
/** How much of a text is in the top third of page one. */
export type Part = "whole" | "partly" | "none";

export interface PdfReport {
  schema_version: "1.0";
  created_at: string;
  cv: { sha256: string; schema_version: string };
  pdf: {
    sha256: string;
    size_bytes: number;
    page_count: number;
    page_width_mm: number;
    page_height_mm: number;
    image_count: number;
    fonts: { name: string; embedded: boolean }[] | null;
    links: string[] | null;
  };
  page_limit: {
    max_pages: number;
    fits: boolean;
    excess: { pages: number; lines: number; words: number; height_mm: number; free_mm: number } | null;
  };
  text: {
    matches_cv: boolean;
    differences: Difference[] | null;
    smallest_font_pt: number | null;
    unlinked: { path: string; text: string }[] | null;
  };
  hidden_text: {
    in_pdf: HiddenText[] | null;
    invisible_characters: { path: string; character: string; count: number }[] | null;
  };
  top_third: {
    height_mm: number;
    header: Part | null;
    summary: Part | null;
    latest_job: { path: string; page: number; top_mm: number; top_third: Part | null } | null;
    text: string | null;
  };
  page_breaks: {
    stranded_headings: { path: string; page: number; text: string }[] | null;
    last_page: { lines: number; filled_share: number; nearly_empty: boolean };
  };
  texts: {
    path: string;
    kind: TextKind;
    page: number | null;
    end_page: number | null;
    top_mm: number | null;
    lines: number | null;
    top_third: Part | null;
  }[];
}

/** A last page filled less than this is nearly empty. */
const NEARLY_EMPTY = 0.2;

const MM_PER_POINT = 25.4 / 72;
const mm = (points: number): number => Math.round(points * MM_PER_POINT * 10) / 10;

const KINDS: Partial<Record<RowKind, TextKind>> = { section: "section_heading", entry: "entry_heading", position: "entry_heading" };

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const orNull = <T>(items: T[]): T[] | null => (items.length > 0 ? items : null);

// Where the letters of a line are, as shares of the font size above and below the baseline.
const top = ({ baseline, size }: PdfChar): number => baseline - size * 0.75;
const bottom = ({ baseline, size }: PdfChar): number => baseline + size * 0.25;

/** The number of different lines the characters stand on. */
function countLines(chars: PdfChar[]): number {
  const lines: PdfChar[] = [];
  for (const char of chars) {
    if (!lines.some(({ page, baseline }) => page === char.page && Math.abs(baseline - char.baseline) < 2)) lines.push(char);
  }
  return lines.length;
}

const readable = (chars: PdfChar[]): string =>
  chars
    .map(({ text, startsLine }) => (startsLine ? `\n${text}` : text))
    .join("")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .trim();

/** Height of the text of a page from its top margin, in points. */
function usedHeight(chars: PdfChar[], page: number): number {
  const lowest = Math.max(0, ...chars.filter((char) => char.page === page).map(bottom));
  return Math.max(0, lowest - PAGE.marginTop / MM_PER_POINT);
}

function topThirdPart(chars: PdfChar[], limit: number): Part {
  const inside = (char: PdfChar): boolean => char.page === 1 && bottom(char) <= limit;
  if (chars.every(inside)) return "whole";
  return chars.some(inside) ? "partly" : "none";
}

interface ReportInput {
  source: LoadedCv;
  rows: Row[];
  pdf: Uint8Array;
  content: PdfContent;
  maxPages: number;
  createdAt: string;
}

export function buildReport({ source, rows, pdf, content, maxPages, createdAt }: ReportInput): PdfReport {
  const { pages, fonts, links, images, hidden } = content;
  const chars = content.chars.filter(({ text }) => text.trim() !== "");
  const { differences, places } = compareText(rows, content.chars);
  const pageCount = pages.length;
  const [first = { width: 0, height: 0 }] = pages;
  const third = first.height / 3;

  const spansOf = ({ spans, right }: Row): Span[] => (right ? [...spans, right] : spans);
  const spans = rows.flatMap((row) => spansOf(row).map((span) => ({ span, kind: KINDS[row.kind] ?? "text" })));

  const overflow = content.chars.filter(({ page }) => page > maxPages);
  const visibleOverflow = overflow.filter(({ text }) => text.trim() !== "");
  const excessHeight = pages.map((_, i) => i + 1).filter((page) => page > maxPages).reduce((sum, page) => sum + usedHeight(chars, page), 0);

  const stranded = rows.flatMap((row, i) => {
    const next = rows[i + 1];
    if (!next || !KINDS[row.kind]) return [];
    const [heading] = row.spans;
    const end = spansOf(row).flatMap((span) => places.get(span) ?? []).at(-1);
    const start = spansOf(next).flatMap((span) => places.get(span) ?? [])[0];
    if (!heading || !end || !start || start.page <= end.page) return [];
    return [{ path: heading.path, page: end.page, text: heading.text }];
  });

  const invisible = spans.flatMap(({ span }) => {
    const counts = Map.groupBy([...span.text.matchAll(INVISIBLE)], ([character]) => characterCode(character));
    return [...counts].map(([character, found]) => ({ path: span.path, character, count: found.length }));
  });

  /** The part of all texts under a path; null when one of them was not found. */
  const partOf = (prefix: string): Part | null => {
    const found = spans.filter(({ span }) => span.path.startsWith(prefix)).map(({ span }) => places.get(span));
    return found.length === 0 || found.includes(undefined) ? null : topThirdPart(found.flatMap((place) => place ?? []), third);
  };
  // The newest job stands first in the contract.
  const jobIndex = source.cv.experience?.findIndex(({ type }) => type === "job") ?? -1;
  const jobPath = `/experience/${jobIndex}`;
  const jobStart = places.get(spans.find(({ span }) => span.path === `${jobPath}/company`)?.span as Span)?.[0];

  const onLastPage = chars.filter(({ page }) => page === pageCount);
  const contentHeight = (PAGE.height - PAGE.marginTop - PAGE.marginBottom) / MM_PER_POINT;
  const filled = Math.min(1, Math.round((usedHeight(chars, pageCount) / contentHeight) * 100) / 100);

  return {
    schema_version: "1.0",
    created_at: createdAt,
    cv: { sha256: source.sha256, schema_version: source.cv.schema_version },
    pdf: {
      sha256: sha256(pdf),
      size_bytes: pdf.length,
      page_count: pageCount,
      page_width_mm: mm(first.width),
      page_height_mm: mm(first.height),
      image_count: images,
      fonts: orNull(fonts),
      links: orNull(links),
    },
    page_limit: {
      max_pages: maxPages,
      fits: pageCount <= maxPages,
      excess:
        pageCount <= maxPages
          ? null
          : {
              pages: pageCount - maxPages,
              lines: countLines(visibleOverflow),
              words: readable(overflow).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length,
              height_mm: mm(excessHeight),
              free_mm: mm(Math.max(0, contentHeight - usedHeight(chars, maxPages))),
            },
    },
    text: {
      matches_cv: differences.length === 0,
      differences: orNull(differences),
      smallest_font_pt: chars.length === 0 ? null : Math.round(chars.reduce((min, { size }) => Math.min(min, size), Infinity) * 10) / 10,
      unlinked: orNull(unsafeLinks(rows).map(({ path, text }) => ({ path, text }))),
    },
    hidden_text: { in_pdf: orNull(hidden), invisible_characters: orNull(invisible) },
    top_third: {
      height_mm: mm(third),
      header: partOf("/header/"),
      summary: partOf("/summary/"),
      latest_job: jobStart
        ? { path: jobPath, page: jobStart.page, top_mm: mm(top(jobStart)), top_third: partOf(`${jobPath}/`) }
        : null,
      text: readable(content.chars.filter((char) => char.page === 1 && bottom(char) <= third)) || null,
    },
    page_breaks: {
      stranded_headings: orNull(stranded),
      last_page: { lines: countLines(onLastPage), filled_share: filled, nearly_empty: pageCount > 1 && filled < NEARLY_EMPTY },
    },
    texts: spans.map(({ span, kind }) => {
      const place = places.get(span)?.filter(({ text }) => text.trim() !== "") ?? [];
      const [start, end] = [place[0], place.at(-1)];
      if (!start || !end) return { path: span.path, kind, page: null, end_page: null, top_mm: null, lines: null, top_third: null };
      return {
        path: span.path,
        kind,
        page: start.page,
        end_page: end.page,
        top_mm: mm(top(start)),
        lines: countLines(place),
        top_third: topThirdPart(place, third),
      };
    }),
  };
}

let check: ((value: unknown) => string[]) | undefined;

/** Every violation of the contract of pdf-report.json; empty when the value follows it. */
export function reportViolations(value: unknown): string[] {
  check ??= compileSchema(
    JSON.parse(readFileSync(new URL("../contract/pdf-report.schema.json", import.meta.url), "utf8")) as SchemaObject,
  );
  return check(value);
}
