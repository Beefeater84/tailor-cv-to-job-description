// Reads a finished PDF: its text with positions, fonts, links, pictures, and text a reader cannot see.
import { fileURLToPath } from "node:url";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy, TextItem } from "pdfjs-dist/types/src/display/api.js";

/** One character of the text of the PDF, in the order of the file. */
export interface PdfChar {
  text: string;
  /** From 1. */
  page: number;
  /** Baseline, in points from the top of the page. */
  baseline: number;
  /** Font size in points. */
  size: number;
  /** The character starts a new line of the page. */
  startsLine: boolean;
}

export type HiddenReason = "invisible_mode" | "transparent" | "low_contrast" | "tiny" | "outside_page" | "invisible_character";

export interface HiddenText {
  page: number;
  reason: HiddenReason;
  text: string;
}

export interface PdfContent {
  pages: { width: number; height: number }[];
  chars: PdfChar[];
  fonts: { name: string; embedded: boolean }[];
  links: string[];
  images: number;
  hidden: HiddenText[];
}

/** Contrast with the white page below this is not readable; the lightest text of the template has more than 9. */
const MIN_CONTRAST = 3;
/** Points. The smallest text of the template is 9. */
const MIN_FONT_SIZE = 6;

/** Characters that show nothing: zero-width characters, direction marks, tags, control characters. */
export const INVISIBLE = /(?!\s)[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]/gu;

export const characterCode = (character: string): string =>
  `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;

// pdf.js wants a trailing "/" on Windows too. The maps are for Asian fonts.
const CMAPS = fileURLToPath(new URL("./cmaps/", import.meta.resolve("pdfjs-dist/package.json"))).replaceAll("\\", "/");

type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: ArrayLike<number>): Matrix => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = Array.from(n);
  return [
    m[0] * a + m[2] * b,
    m[1] * a + m[3] * b,
    m[0] * c + m[2] * d,
    m[1] * c + m[3] * d,
    m[0] * e + m[2] * f + m[4],
    m[1] * e + m[3] * f + m[5],
  ];
};

const scale = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** WCAG contrast of a "#rrggbb" colour with white; null for a pattern or another unknown colour. */
function contrastWithWhite(color: string | null): number | null {
  const channels = color?.match(/^#(..)(..)(..)$/)?.slice(1);
  if (!channels) return null;
  const [r = 0, g = 0, b = 0] = channels.map((hex) => {
    const value = parseInt(hex, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

interface DrawState {
  matrix: Matrix;
  text: Matrix;
  fontSize: number;
  mode: number;
  alpha: number;
  color: string | null;
}

/** Invisible modes of the text operator: 3 draws nothing, 7 only clips. */
const INVISIBLE_MODES = new Set([3, 7]);

function reasonFor({ matrix, text, fontSize, mode, alpha, color }: DrawState, [left = 0, low = 0, right = 0, high = 0]: number[]): HiddenReason | null {
  const [, , , , x, y] = multiply(matrix, text);
  if (x < left || x > right || y < low || y > high) return "outside_page";
  if (INVISIBLE_MODES.has(mode)) return "invisible_mode";
  if (alpha < 0.3) return "transparent";
  if (fontSize * scale(multiply(matrix, text)) < MIN_FONT_SIZE) return "tiny";
  const contrast = contrastWithWhite(color);
  return contrast !== null && contrast < MIN_CONTRAST ? "low_contrast" : null;
}

/** Follows the drawing operators of a page: how each text is drawn, and how many pictures there are. */
async function readDrawing(page: PDFPageProxy): Promise<{ hidden: Omit<HiddenText, "page">[]; images: number }> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const identity: Matrix = [1, 0, 0, 1, 0, 0];
  let state: DrawState = { matrix: identity, text: identity, fontSize: 0, mode: 0, alpha: 1, color: "#000000" };
  const saved: DrawState[] = [];
  const hidden: Omit<HiddenText, "page">[] = [];
  let images = 0;
  let run: Omit<HiddenText, "page"> | null = null;

  fnArray.forEach((operator, i) => {
    const args = (argsArray[i] ?? []) as unknown[];
    switch (operator) {
      case OPS.save:
        saved.push({ ...state });
        break;
      case OPS.paintFormXObjectBegin:
        saved.push({ ...state });
        if (args[0]) state = { ...state, matrix: multiply(state.matrix, args[0] as number[]) };
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = saved.pop() ?? state;
        break;
      case OPS.transform:
        state = { ...state, matrix: multiply(state.matrix, args as number[]) };
        break;
      case OPS.beginText:
        state = { ...state, text: identity };
        break;
      case OPS.moveText:
        state = { ...state, text: multiply(state.text, [1, 0, 0, 1, args[0] as number, args[1] as number]) };
        break;
      case OPS.setTextMatrix:
        state = { ...state, text: multiply(identity, (typeof args[0] === "number" ? args : args[0]) as ArrayLike<number>) };
        break;
      case OPS.setFont:
        state = { ...state, fontSize: Math.abs(args[1] as number) };
        break;
      case OPS.setTextRenderingMode:
        state = { ...state, mode: args[0] as number };
        break;
      case OPS.setFillRGBColor:
        state = { ...state, color: args[0] as string };
        break;
      case OPS.setFillColorN:
        state = { ...state, color: null };
        break;
      case OPS.setGState:
        for (const [key, value] of args[0] as [string, unknown][]) if (key === "ca") state = { ...state, alpha: value as number };
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageXObjectRepeat:
      case OPS.paintImageMaskXObject:
        images++;
        break;
      case OPS.showText: {
        const text = (args[0] as ({ unicode?: string } | number | null)[])
          .map((glyph) => (glyph !== null && typeof glyph === "object" ? (glyph.unicode ?? "") : ""))
          .join("");
        const reason = reasonFor(state, page.view);
        if (reason === null) {
          if (text.trim() !== "") run = null;
        } else if (run && run.reason === reason) {
          run.text += text;
        } else {
          run = { reason, text };
          hidden.push(run);
        }
        break;
      }
    }
  });
  return { hidden: hidden.filter(({ text }) => text.trim() !== ""), images };
}

export async function readPdf(bytes: Uint8Array): Promise<PdfContent> {
  // pdf.js takes over the buffer, so it gets a copy.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, cMapUrl: CMAPS, cMapPacked: true, fontExtraProperties: true });
  try {
    const document = await task.promise;
    const content: PdfContent = { pages: [], chars: [], fonts: [], links: [], images: 0, hidden: [] };
    const fonts = new Map<string, boolean>();
    const links = new Set<string>();
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      content.pages.push({ width, height });

      const { hidden, images } = await readDrawing(page);
      content.images += images;
      content.hidden.push(...hidden.map((entry) => ({ page: number, ...entry })));

      const { items } = await page.getTextContent({ disableNormalization: true });
      const runs = items.filter((item) => "str" in item && item.str !== "") as TextItem[];
      let previous: { x1: number; baseline: number; size: number } | null = null;
      for (const { str, transform, width: length, fontName } of runs) {
        const [x, y, size] = [Number(transform[4]), Number(transform[5]), Math.hypot(Number(transform[2]), Number(transform[3]))];
        const baseline = height - y;
        const newLine = previous === null || Math.abs(previous.baseline - baseline) > Math.min(previous.size, size) / 3;
        const add = (text: string, startsLine: boolean): void => void content.chars.push({ text, page: number, baseline, size, startsLine });
        // A gap between two runs that has no space character of its own.
        if (!newLine && previous && x - previous.x1 > size * 0.15 && !/^\s/.test(str) && !/\s$/.test(content.chars.at(-1)?.text ?? "")) add(" ", false);
        [...str].forEach((text, i) => add(text, newLine && i === 0));
        // pdf.js leaves out a text that starts outside the page; `readDrawing` finds it.
        if (str.trim() !== "" && x + length > width + 1) {
          content.hidden.push({ page: number, reason: "outside_page", text: str });
        }
        for (const [character] of str.matchAll(INVISIBLE)) {
          content.hidden.push({ page: number, reason: "invisible_character", text: characterCode(character) });
        }
        previous = { x1: x + length, baseline, size };
        const font = page.commonObjs.get(fontName) as { name?: string; missingFile?: boolean };
        fonts.set((font.name ?? fontName).replace(/^[A-Z]{6}\+/, ""), font.missingFile !== true);
      }
      for (const { url } of (await page.getAnnotations()) as { url?: string }[]) if (url) links.add(url);
    }
    content.fonts = [...fonts].map(([name, embedded]) => ({ name, embedded })).sort((a, b) => (a.name < b.name ? -1 : 1));
    content.links = [...links];
    return content;
  } finally {
    await task.destroy();
  }
}
