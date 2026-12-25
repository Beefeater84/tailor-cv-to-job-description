// Finds text a reader of the PDF does not see: drawn invisibly, too small, or in the colour of what is behind it.
import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface HiddenText {
  reason: string;
  text: string;
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Points. The small print of a CV is 6 or more. */
const MIN_SIZE = 3;
const INVISIBLE_MODES = [3, 7];
/** How far apart two colours have to be, of 255, for a reader to see one on the other. */
const MIN_CONTRAST = 16;
const FILLS: number[] = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
const IMAGES: number[] = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject];

interface State {
  matrix: Matrix;
  /** "#rrggbb"; null for a pattern. */
  color: string | null;
  alpha: number;
  mode: number;
  size: number;
}

function similar(a: string, b: string): boolean {
  const channels = (color: string): number[] => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
  const other = channels(b);
  return channels(a).every((channel, i) => Math.abs(channel - (other[i] ?? 0)) < MIN_CONTRAST);
}

/** Reads the drawing operators of a page. Returns the hidden runs and the number of all characters. */
export function findHiddenText({ fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] }): {
  hidden: HiddenText[];
  characters: number;
} {
  const hidden: HiddenText[] = [];
  let characters = 0;
  let state: State = { matrix: [1, 0, 0, 1, 0, 0], color: "#000000", alpha: 1, mode: 0, size: 1 };
  const stack: State[] = [];
  /** What is drawn so far; a null colour is an image or a pattern, where text counts as visible. */
  const areas: { box: [number, number, number, number]; color: string | null }[] = [];
  let line: Matrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;

  const paint = (box: ArrayLike<number>, color: string | null): void => {
    const corners = [[0, 1], [0, 3], [2, 1], [2, 3]].map(([x = 0, y = 0]) => apply(state.matrix, box[x] ?? 0, box[y] ?? 0));
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    areas.push({ box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color });
  };
  const move = (x: number, y: number): void => {
    line = multiply(line, [1, 0, 0, 1, x, y]);
  };
  const show = (glyphs: unknown): void => {
    if (!Array.isArray(glyphs)) return;
    const text = glyphs.map((glyph) => (typeof glyph === "number" ? (glyph < -200 ? " " : "") : ((glyph as { unicode?: string } | null)?.unicode ?? ""))).join("");
    characters += text.replace(/\s/g, "").length;
    const matrix = multiply(state.matrix, line);
    const size = Math.abs(state.size) * Math.hypot(matrix[2], matrix[3]);
    const [x, y] = [matrix[4], matrix[5]];
    const middle = y + Math.sign(matrix[3]) * size * 0.3;
    const behind = areas.findLast(({ box }) => x >= box[0] - 1 && x <= box[2] + 1 && middle >= box[1] && middle <= box[3]);
    const background = behind ? behind.color : "#ffffff";
    const reason =
      INVISIBLE_MODES.includes(state.mode) || state.alpha < 0.05
        ? "invisible text"
        : size < MIN_SIZE
          ? "tiny text"
          : state.color !== null && background !== null && similar(state.color, background)
            ? "text in the colour of its background"
            : null;
    if (reason === null) {
      if (text.trim() !== "") open = null;
      return;
    }
    if (open?.reason === reason && Math.abs(open.y - y) < 1) open.run.text += text;
    else {
      const run = { reason, text };
      hidden.push(run);
      open = { reason, y, run };
    }
  };
  let open: { reason: string; y: number; run: HiddenText } | null = null;

  fnArray.forEach((operator, i) => {
    const args = (argsArray[i] ?? []) as unknown[];
    const number = (n: number): number => Number(args[n] ?? 0);
    switch (operator) {
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...state });
        if (args[0]) state.matrix = multiply(state.matrix, args[0] as Matrix);
        break;
      case OPS.transform:
        state.matrix = multiply(state.matrix, args as unknown as Matrix);
        break;
      case OPS.setFillRGBColor:
        state.color = typeof args[0] === "string" ? args[0] : null;
        break;
      case OPS.setFillColorN:
        state.color = null;
        break;
      case OPS.setGState:
        for (const [key, value] of args[0] as [string, unknown][]) {
          if (key === "ca") state.alpha = Number(value);
          if (key === "Font" && Array.isArray(value)) state.size = Number(value[1]);
        }
        break;
      case OPS.setTextRenderingMode:
        state.mode = number(0);
        break;
      case OPS.setFont:
        state.size = number(1);
        break;
      case OPS.beginText:
        line = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setTextMatrix:
        line = [...((args.length === 1 ? args[0] : args) as Matrix)] as Matrix;
        break;
      case OPS.moveText:
        move(number(0), number(1));
        break;
      case OPS.setLeading:
        leading = -number(0);
        break;
      case OPS.setLeadingMoveText:
        leading = number(1);
        move(number(0), number(1));
        break;
      case OPS.nextLine:
        move(0, leading);
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        show(args[0]);
        break;
      case OPS.nextLineShowText:
        move(0, leading);
        show(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        move(0, leading);
        show(args[2]);
        break;
      case OPS.constructPath:
        if (FILLS.includes(number(0)) && args[2] && state.alpha > 0.05) paint(args[2] as ArrayLike<number>, state.color);
        break;
      case OPS.shadingFill:
        areas.push({ box: [-Infinity, -Infinity, Infinity, Infinity], color: null });
        break;
      default:
        if (IMAGES.includes(operator)) paint([0, 0, 1, 1], null);
    }
  });
  return {
    hidden: hidden.map(({ reason, text }) => ({ reason, text: text.replace(/\s+/g, " ").trim() })).filter(({ text }) => text !== ""),
    characters,
  };
}
