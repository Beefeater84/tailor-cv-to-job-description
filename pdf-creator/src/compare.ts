// Compares the text of the PDF with the text of the CV, in order, and finds where each text of the CV is.
import { SEPARATOR } from "./layout.ts";
import type { Row, Span } from "./layout.ts";
import { INVISIBLE } from "./pdf-content.ts";
import type { PdfChar } from "./pdf-content.ts";

export interface Difference {
  /** The text of the CV that is not in the PDF at this place; "" when the PDF only has more. */
  expected: string;
  /** The text of the PDF at this place; "" when it is missing. */
  found: string;
}

export interface Comparison {
  differences: Difference[];
  /** The characters of the PDF that show each text; no entry for a text that was not found. */
  places: Map<Span, PdfChar[]>;
}

interface Expected {
  text: string;
  span: Span | null;
}

interface Found {
  text: string;
  /** null for a line break. */
  char: PdfChar | null;
}

const BREAK = "\n";
/** Characters that must agree after a difference before the texts count as in step again. */
const IN_STEP = 8;
/** How far a difference is searched for its end, whatever is missing and added in it. */
const MAX_DIFFERENCE = 1500;
/** The same as IN_STEP after a longer difference, where a short agreement is easily by chance. */
const IN_STEP_FAR = 24;

/** Same letters, whatever way they are encoded; without characters that show nothing. */
function plain(text: string): string[] {
  return [...text.toWellFormed().replace(INVISIBLE, "").normalize("NFD").replace(/[\u2010\u2011]/g, "-").replace(/\s/gu, " ")];
}

function expectedText(rows: Row[]): Expected[] {
  const result: Expected[] = [];
  const add = (text: string, span: Span | null): void => {
    for (const character of plain(text)) {
      if (character === " " && (result.length === 0 || result.at(-1)?.text === " ")) continue;
      result.push({ text: character, span });
    }
  };
  for (const { spans, right } of rows) {
    spans.forEach((span, i) => {
      if (i > 0) add(SEPARATOR, null);
      add(span.text, span);
    });
    if (right) {
      add(" ", null);
      add(right.text, right);
    }
    add(" ", null);
  }
  if (result.at(-1)?.text === " ") result.pop();
  return result;
}

/** The text of the PDF with one BREAK per line break and no spaces around it. */
function foundText(chars: PdfChar[]): Found[] {
  const result: Found[] = [];
  for (const char of chars) {
    if (char.startsLine) {
      while (result.at(-1)?.text === " ") result.pop();
      if (result.length > 0 && result.at(-1)?.text !== BREAK) result.push({ text: BREAK, char: null });
    }
    for (const text of plain(char.text)) {
      if (text === " " && (result.length === 0 || [" ", BREAK].includes(result.at(-1)?.text ?? ""))) continue;
      result.push({ text, char });
    }
  }
  while ([" ", BREAK].includes(result.at(-1)?.text ?? "")) result.pop();
  return result;
}

/** The next positions when the texts agree at (i, j), else null. A line break is a space, nothing, or a hyphenation. */
function step(expected: Expected[], found: Found[], i: number, j: number): [number, number] | null {
  const want = expected[i]?.text;
  const have = found[j]?.text;
  if (want === undefined || have === undefined) return null;
  if (want === have) return [i + 1, j + 1];
  if (have === BREAK) return want === " " ? [i + 1, j + 1] : [i, j + 1];
  if (have === "-" && found[j + 1]?.text === BREAK && want !== " ") return [i, j + 2];
  return null;
}

function inStep(expected: Expected[], found: Found[], i: number, j: number, length = IN_STEP): boolean {
  for (let agreed = 0; agreed < length; agreed++) {
    if (i === expected.length && j === found.length) return true;
    const next = step(expected, found, i, j);
    if (!next) return false;
    [i, j] = next;
  }
  return true;
}

/** The nearest place after a difference where the texts agree again; their ends when there is none. */
function resume(expected: Expected[], found: Found[], i: number, j: number): [number, number] {
  for (let skipped = 1; skipped <= MAX_DIFFERENCE; skipped++) {
    for (let k = 0; k <= skipped; k++) {
      const [a, b] = [i + k, j + skipped - k];
      if (a <= expected.length && b <= found.length && inStep(expected, found, a, b)) return [a, b];
    }
  }
  // A longer difference is a whole block that is missing or added.
  for (let skipped = MAX_DIFFERENCE + 1; skipped <= Math.max(expected.length - i, found.length - j); skipped++) {
    if (i + skipped <= expected.length && inStep(expected, found, i + skipped, j, IN_STEP_FAR)) return [i + skipped, j];
    if (j + skipped <= found.length && inStep(expected, found, i, j + skipped, IN_STEP_FAR)) return [i, j + skipped];
  }
  return [expected.length, found.length];
}

const join = (parts: { text: string }[]): string => parts.map(({ text }) => (text === BREAK ? " " : text)).join("").normalize("NFC");

export function compareText(rows: Row[], chars: PdfChar[]): Comparison {
  const expected = expectedText(rows);
  const found = foundText(chars);
  const differences: Difference[] = [];
  const places = new Map<Span, PdfChar[]>();
  let [i, j] = [0, 0];
  while (i < expected.length || j < found.length) {
    const next = step(expected, found, i, j);
    if (!next) {
      const [a, b] = resume(expected, found, i, j);
      differences.push({ expected: join(expected.slice(i, a)), found: join(found.slice(j, b)) });
      [i, j] = [a, b];
      continue;
    }
    const span = expected[i]?.span;
    const char = found[j]?.char;
    if (span && char && next[0] > i) {
      const place = places.get(span);
      if (place) place.push(char);
      else places.set(span, [char]);
    }
    [i, j] = next;
  }
  return { differences, places };
}
