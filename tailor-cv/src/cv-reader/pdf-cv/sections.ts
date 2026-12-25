// Which job or project a place in the CV belongs to. The text is in reading order, so an entry reaches from the line
// that names it to the line that names the next one.
import type { CvText, Span } from "./backing.ts";
import { isDateLine } from "./dates.ts";

/** `unclear`: the layout does not say. The fact is kept with a warning. */
export type Verdict = "ok" | "unclear" | "wrong";
const RANK: Verdict[] = ["ok", "unclear", "wrong"];
export const best = (verdicts: Verdict[]): Verdict => RANK.find((verdict) => verdicts.includes(verdict)) ?? "wrong";
export const worst = (verdicts: Verdict[]): Verdict => RANK.findLast((verdict) => verdicts.includes(verdict)) ?? "ok";

export interface Anchor {
  /** The `ref` of the job or project. */
  key: string;
  kind: "job" | "project";
  position: number;
}

/** Where a title or a date stands, seen from the line that names the job. */
export type Side = "before" | "after" | "mixed";

/** Lines this close to the name of a job are its heading. */
const HEADING_LINES = 3;

const TOPIC =
  "experience|employment|employment history|work history|career|career history|education|skills|languages|projects|achievements|awards|honou?rs|certifications?|certificates|courses|training|publications|volunteering|interests|hobbies|summary|profile|about|about me|contacts?|contact details|references|links in the file|berufserfahrung|ausbildung|kenntnisse|sprachen|projekte|erfolge|formation|compétences|langues|expérience|experiencia|educación|habilidades|idiomas|proyectos|опыт работы|опыт|образование|навыки|языки|проекты|достижения";
const HEADING = new RegExp(
  `^(?:(?:work|professional|technical|key|core|personal|side|other|selected|relevant|additional|main|own|open[- ]source) ){0,2}(?:${TOPIC})(?: (?:and|&) \\p{L}+)?:?$`,
  "iu",
);

export const isHeading = (line: string): boolean => HEADING.test(line);

export class Sections {
  readonly #cv: CvText;
  readonly #anchors: (Anchor & { line: number })[];
  readonly #headings: Set<number>;
  readonly #looseDates: Set<number>;

  constructor(cv: CvText, anchors: Anchor[], titles: Span[] = []) {
    this.#cv = cv;
    this.#anchors = anchors
      .map((anchor) => ({ ...anchor, line: cv.lineAt(anchor.position) }))
      .sort((a, b) => a.position - b.position);
    const named = new Set(this.#anchors.map((anchor) => anchor.line));
    const has = (test: (line: string) => boolean): number[] =>
      cv.lines.flatMap((line, i) => (!named.has(i) && test(cv.slice(line)) ? [i] : []));
    this.#headings = new Set(has(isHeading));
    // Dates one under another, or with one line between them that names no job or role, are a column of their own.
    const titled = new Set([...named, ...titles.map((title) => cv.lineAt(title.start))]);
    const dates = has(isDateLine);
    this.#looseDates = new Set(
      dates.filter((line) =>
        [-1, 1].some((step) => dates.includes(line + step) || (dates.includes(line + 2 * step) && !titled.has(line + step))),
      ),
    );
  }

  /** On which side of the names of the jobs the given places are, seen at the first job. */
  side(spans: Span[]): Side {
    const first = this.#anchors.find((anchor) => anchor.kind === "job");
    if (!first) return "mixed";
    const lines = spans.map((span) => this.#cv.lineAt(span.start));
    const before = lines.some((line) => line < first.line && first.line - line <= HEADING_LINES && !this.#headingIn(line, first.line));
    const after = lines.some((line) => line >= first.line && line - first.line <= HEADING_LINES);
    return before && !after ? "before" : after && !before ? "after" : "mixed";
  }

  /** Whether a place belongs to a job or project. `side` is given for a title or a date, which may stand above the name. */
  belongs(span: Span, key: string, side?: Side): Verdict {
    const line = this.#cv.lineAt(span.start);
    const here = this.#anchors.filter((anchor) => anchor.line === line);
    if (here.some((anchor) => anchor.key === key)) return "ok";
    if (this.#looseDates.has(line)) return "unclear";

    const nextLine = this.#anchors.find((anchor) => anchor.line > line)?.line;
    const next = this.#anchors.filter((anchor) => anchor.line === nextLine);
    const close = nextLine !== undefined && nextLine - line <= HEADING_LINES && !this.#headingIn(line, nextLine);
    const ownNext = close && next.some((anchor) => anchor.key === key);

    const last = this.#anchors.findLast((anchor) => anchor.line <= line);
    const previous = last && !this.#headingIn(last.line, line + 1) ? this.#anchors.filter((a) => a.position === last.position) : [];
    const ownPrevious = previous.some((anchor) => anchor.key === key);
    if (side !== undefined && here.length === 0) {
      if (previous.length === 0) return ownNext ? "ok" : "unclear";
      if (close && side === "before") return ownNext ? "ok" : next.some((anchor) => anchor.kind === "job") ? "wrong" : "unclear";
      if (close && side === "mixed" && ownNext !== ownPrevious) return "unclear";
    }
    if (previous.length === 0) return "unclear";
    if (ownPrevious) return "ok";
    return previous.every((anchor) => anchor.kind === "job") ? "wrong" : "unclear";
  }

  /** Whether a job is named on the line of a place. */
  isJobLine(span: Span): boolean {
    const line = this.#cv.lineAt(span.start);
    return this.#anchors.some((anchor) => anchor.kind === "job" && anchor.line === line);
  }

  #headingIn(from: number, to: number): boolean {
    for (let line = from + 1; line < to; line++) if (this.#headings.has(line)) return true;
    return false;
  }
}

/**
 * Whether a value (dates, an institution, a year) belongs to a title, when several titles each have one. All arguments
 * are line numbers; `values` are the lines of all values of this kind.
 */
export function pairs(title: number, value: number, titles: number[], values: number[]): Verdict {
  if (title === value) return "ok";
  // The value stands on the line of another title, or this title has one on its own line.
  if (titles.includes(value) || values.includes(title)) return "wrong";
  const [low, high] = [Math.min(title, value), Math.max(title, value)];
  if (titles.some((line) => line > low && line < high)) return "wrong";
  if (values.some((line) => line > low && line < high)) return "unclear";
  const others = titles.filter((line) => line !== title);
  // Another title on the far side of the value may own it as well: the first and the last title show the usual order.
  const rival = value > title ? others.some((line) => line > value && line - value <= HEADING_LINES) : others.some((line) => line < value && value - line <= HEADING_LINES);
  if (!rival) return "ok";
  const near = (line: number, step: 1 | -1): boolean => values.includes(line + step) || values.includes(line + 2 * step);
  const [first, last] = [Math.min(...titles), Math.max(...titles)];
  const after = near(first, 1) && near(last, 1);
  const before = near(first, -1) && near(last, -1);
  if (after === before) return "unclear";
  return value > title === after ? "ok" : "wrong";
}
