// Which job or project a place in the CV belongs to. The text is in reading order, so an entry reaches from the line
// that names it to the line that names the next one.
import type { CvText, Span } from "./backing.ts";
import { isDateLine, parseDates } from "./dates.ts";

/** `unclear`: the layout does not say. The fact is kept with a warning. */
export type Verdict = "ok" | "unclear" | "wrong";
const RANK: Verdict[] = ["ok", "unclear", "wrong"];
export const best = (verdicts: Verdict[]): Verdict => RANK.find((verdict) => verdicts.includes(verdict)) ?? "wrong";
export const worst = (verdicts: Verdict[]): Verdict => RANK.findLast((verdict) => verdicts.includes(verdict)) ?? "ok";

export interface Anchor {
  /** The `ref` of the job or project. */
  key: string;
  kind: "job" | "project";
  start: number;
  end: number;
}

/** The part of a paragraph that is about one job. `keys` has several when nothing shows where one ends. */
interface Entry extends Span {
  keys: Set<string>;
}

/** What ends an entry in a paragraph of jobs; a closing bracket only when there is nothing better. */
const ENTRY_ENDS = [/[;|]\s*|\s·\s/gu, /(?<=[\p{L}\p{N}]{4}|\d|\))\.\s+(?=\p{Lu}|\d|$)/gu, /\),?\s+(?:and\s+)?/gu];

/** What may stand between the title, the dates and the company of one entry: "2010 - 2014: Analyst at Birch". */
const WITHIN_ENTRY = /^[\s,:@|·()-]*(?:at|in|for|with|bei|chez|en|hos|på|в)?\s*$/iu;
/** A title, a name or dates at the end of a line that goes on in the next one. */
const GOES_ON = /^[ ]*(?:[,:]|-|(?:at|in|for|with|and|bei|und|chez|et|en|y|hos|på|в|и))[ ]*\n|^[ ]*\n(?:at|bei|chez|hos)(?!\p{L})/iu;
/** Jobs further apart than this are not in one paragraph, unless a sign shows where one ends. */
const PARAGRAPH_ENTRY = 200;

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
  readonly #entries: Entry[];

  constructor(cv: CvText, anchors: Anchor[], titles: Span[] = []) {
    this.#cv = cv;
    this.#anchors = anchors
      .map((anchor) => ({ ...anchor, line: cv.lineAt(anchor.start) }))
      .sort((a, b) => a.start - b.start);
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
    this.#entries = this.#findEntries(titles);
  }

  /**
   * Jobs one after another in a paragraph: "Analyst at Birch, 2010 - 2014; Tester at Cedar, 2008 - 2010". Lines mean
   * nothing there, so each job gets the text between the signs that end an entry.
   */
  #findEntries(titles: Span[]): Entry[] {
    const jobs = this.#anchors.filter((anchor) => anchor.kind === "job");
    const heads = [...titles, ...parseDates(this.#cv.text)];
    const entries: Entry[] = [];
    let group: Entry[] = [];
    let lead: Entry | null = null;
    const lineOf = (position: number): Span => this.#cv.lines[this.#cv.lineAt(position)] ?? { start: 0, end: 0 };
    const close = (): void => {
      if (new Set(group.flatMap((entry) => [...entry.keys])).size > 1) entries.push(...(lead ? [lead] : []), ...group);
      group = [];
    };
    const open = (job: Anchor, previous?: Anchor): void => {
      close();
      const line = lineOf(job.start);
      // The title and the dates before the name may stand on the lines above.
      let start = job.start;
      for (let head: Span | undefined = job; head; ) {
        start = head.start;
        head = heads.find((span) => span.end <= start && WITHIN_ENTRY.test(this.#cv.text.slice(span.end, start)));
      }
      group = [{ start: line.start, end: lineOf(job.end - 1).end, keys: new Set([job.key]) }];
      // They may be of the job above as well, unless the text goes on: "Analyst at" and the company on the next line.
      const goesOn = heads.some((head) => head.start < line.start && head.end > start && this.#goesOn(head));
      lead = start < line.start ? { start, end: line.start, keys: new Set(goesOn || !previous ? [job.key] : [previous.key, job.key]) } : null;
    };
    jobs.forEach((job, i) => {
      const previous = jobs[i - 1];
      const last = group.at(-1);
      if (!previous || !last) return open(job);
      if (job.start < previous.end) {
        last.keys.add(job.key);
        return;
      }
      const between = this.#cv.text.slice(previous.end, job.start);
      const start = this.#entryStart(between, previous.end, heads);
      const end = lineOf(job.end - 1).end;
      if (start !== null) {
        last.end = start;
        group.push({ start, end, keys: new Set([job.key]) });
      } else if (between.split("\n").length <= (last.keys.size > 1 ? 2 : 1) || this.#isWrapped(previous, job, heads)) {
        last.keys.add(job.key);
        last.end = end;
      } else open(job, previous);
    });
    close();
    return entries;
  }

  #goesOn({ start, end }: Span): boolean {
    return this.#cv.text.slice(start, end).includes("\n") || GOES_ON.test(this.#cv.text.slice(end, end + 12));
  }

  /** Whether two jobs are in one paragraph: a title, a name or dates between them go on over the end of a line. */
  #isWrapped(previous: Anchor, next: Anchor, heads: Span[]): boolean {
    if (next.start - previous.end > PARAGRAPH_ENTRY) return false;
    return [previous, next, ...heads.filter((head) => head.start >= previous.end && head.end <= next.start)].some((head) =>
      this.#goesOn(head),
    );
  }

  /** Where the entry of the next job starts in the text before its name; null when it starts on a line of its own. */
  #entryStart(between: string, offset: number, heads: Span[]): number | null {
    for (const sign of ENTRY_ENDS) {
      const match = [...between.matchAll(sign)].at(-1);
      if (!match) continue;
      const start = match.index + match[0].length;
      const inLine = !between.slice(start).includes("\n");
      // "...; Senior Analyst at" and the company on the next line.
      if (inLine || heads.some((head) => head.start === offset + start)) return offset + start;
    }
    return null;
  }

  /** The parts of a span that may be about a job: all of it, but for the entries of other jobs in a paragraph. */
  clip(span: Span, key: string): Span[] {
    let parts = [span];
    for (const entry of this.#entries) {
      if (entry.keys.has(key)) continue;
      parts = parts.flatMap((part) =>
        [
          { start: part.start, end: Math.min(part.end, entry.start) },
          { start: Math.max(part.start, entry.end), end: part.end },
        ].filter(({ start, end }) => start < end),
      );
    }
    return parts;
  }

  /** Whether a place is in a paragraph of several jobs. */
  inParagraph(span: Span): boolean {
    return this.#entries.some((entry) => span.start < entry.end && entry.start < span.end);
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
    const entries = this.#entries.filter((entry) => span.start < entry.end && entry.start < span.end);
    if (entries.length > 0) {
      const own = entries.filter((entry) => entry.keys.has(key));
      if (own.length === 0) return "wrong";
      return own.length === entries.length && own.every((entry) => entry.keys.size === 1) ? "ok" : "unclear";
    }
    const line = this.#cv.lineAt(span.start);
    // A title may begin at the end of one line and go on beside the name of the job.
    const lastLine = this.#cv.lineAt(span.end - 1);
    const here = this.#anchors.filter((anchor) => anchor.line >= line && anchor.line <= lastLine);
    if (here.some((anchor) => anchor.key === key)) return "ok";
    if (this.#looseDates.has(line)) return "unclear";

    const nextLine = this.#anchors.find((anchor) => anchor.line > line)?.line;
    const next = this.#anchors.filter((anchor) => anchor.line === nextLine);
    const close = nextLine !== undefined && nextLine - line <= HEADING_LINES && !this.#headingIn(line, nextLine);
    const ownNext = close && next.some((anchor) => anchor.key === key);

    const last = this.#anchors.findLast((anchor) => anchor.line <= line);
    const previous = last && !this.#headingIn(last.line, line + 1) ? this.#anchors.filter((a) => a.start === last.start) : [];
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
 * Whether dates belong to a title, when several titles each have their own. All arguments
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

/**
 * Whether a value (an institution, a year) belongs to the title of a degree or a certificate, by the order of all titles
 * and values. Wrong only when another title and its own value stand between, or in a list where every title has a value.
 */
export function belongsToTitle(title: Span, value: Span, titles: Span[], values: Span[]): Verdict {
  const between = (span: Span): boolean =>
    span.start >= Math.min(title.end, value.end) && span.end <= Math.max(title.start, value.start);
  const [otherTitle, otherValue] = [titles.some(between), values.some(between)];
  if (otherTitle && otherValue) return "wrong";
  if (otherTitle || otherValue) return "unclear";
  const order = [...titles.map(({ start }) => ({ start, kind: "title" })), ...values.map(({ start }) => ({ start, kind: "value" }))]
    .filter(({ start }, i, all) => all.findIndex((other) => other.start === start) === i)
    .sort((a, b) => a.start - b.start);
  const valuesFollow = order[0]?.kind === "title";
  if (value.start > title.start === valuesFollow) return "ok";
  return order.every(({ kind }, i) => kind !== order[i + 1]?.kind) && order.length % 2 === 0 ? "wrong" : "unclear";
}
