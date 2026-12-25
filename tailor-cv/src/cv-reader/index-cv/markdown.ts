// The small part of Markdown the index CV uses: sections by heading, list items, paragraphs and plain text.

/** A heading with the text under it; `children` are the sections one level deeper or more. */
export interface Section {
  /** The heading line as written, for example "## Results"; null for the text before the first heading. */
  line: string | null;
  /** The heading text without the marks. */
  heading: string;
  /** Lines before the first deeper heading. */
  lines: string[];
  children: Section[];
}

/** A paragraph, code block or top-level list item, as written. */
export interface Block {
  kind: "text" | "item";
  raw: string;
}

const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})(.*)$/;
const ITEM = /^([-*+]|\d+[.)])(?:\s+|$)/;
const EMPTY_ITEM = /^([-*+]|\d+[.)])$/;
const THEMATIC_BREAK = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
/** The line after the heading of a project section: the link to the index or a fact. */
const SECTION_START = /^(\[Full CV index\b|- (Candidate|Company|Period|Role|Team|Main result):)/;
const DEEPEST_HEADING = 6;

/**
 * The line that closes the code block opened at `open`; null when it is never closed. A new opening mark with a
 * language ("```sh") before the end also means that the block was not closed.
 */
function closingFence(lines: string[], open: number): number | null {
  const mark = FENCE.exec(lines[open] ?? "")?.[1] ?? "";
  for (let i = open + 1; i < lines.length; i++) {
    const [, other = "", info = ""] = FENCE.exec(lines[i] ?? "") ?? [];
    if (other[0] !== mark[0] || other.length < mark.length) continue;
    return info.trim() === "" ? i : null;
  }
  return null;
}

/**
 * Calls `visit` for each line and says whether the line is inside a fenced code block (the fences included).
 * A fence that is never closed is an ordinary line, so it cannot hide the text after it. Returns how many there are.
 */
function eachLine(lines: string[], visit: (line: string, inCode: boolean, index: number) => void): number {
  let end = -1;
  let unclosed = 0;
  lines.forEach((line, i) => {
    if (i > end && FENCE.test(line)) {
      const close = closingFence(lines, i);
      if (close === null) unclosed++;
      else end = close;
    }
    visit(line, i <= end, i);
  });
  return unclosed;
}

/** The number of code blocks that are opened and never closed. */
export const countUnclosedFences = (lines: string[]): number => eachLine(lines, () => {});

/** Blanks HTML comments that take whole lines, outside code blocks: they are not text of the page. */
export function dropComments(lines: string[]): string[] {
  const kept = [...lines];
  let end = -1;
  eachLine(lines, (line, inCode, i) => {
    if (i <= end) kept[i] = "";
    if (i <= end || inCode || !/^\s*<!--/.test(line)) return;
    const close = lines.findIndex((other, j) => j >= i && other.includes("-->"));
    const comment = lines.slice(i, close + 1).join("\n");
    // Not closed, or with text after it: the line stays as it is.
    if (close < 0 || !/^\s*<!--(?:(?!<!--)[\s\S])*-->\s*$/.test(comment)) return;
    kept[i] = "";
    end = close;
  });
  return kept;
}

/** Removes blank lines at both ends and joins the rest. */
export function joinLines(lines: string[]): string {
  return lines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

/**
 * Splits the file into pages: a "---" line starts a new page when the next text line is a project
 * heading, "# title @ company", or a first-level heading with the link or the facts of a project section under it.
 * The second counts even inside a code block, so a block that is not closed ends with its page.
 */
export function splitPages(text: string): string[][] {
  const lines = text.split("\n");
  const textAfter = (i: number): string[] => {
    const found: string[] = [];
    for (let j = i + 1; j < lines.length && found.length < 2; j++) if (lines[j]?.trim()) found.push(lines[j] ?? "");
    return found;
  };
  const sections = cut(lines, (line, i) => {
    const [heading = "", first = ""] = line.trim() === "---" ? textAfter(i) : [];
    return heading.startsWith("# ") && SECTION_START.test(first);
  });
  return sections.flatMap((section) => {
    const code = new Set<number>();
    eachLine(section, (_, inCode, i) => inCode && code.add(i));
    return cut(section, (line, i) => {
      if (code.has(i) || line.trim() !== "---") return false;
      return section.slice(i + 1).find((next) => next.trim() !== "")?.match(/^# .+ @ /) != null;
    });
  });
}

/** Cuts the lines at each separator line; the separators are left out. */
function cut(lines: string[], isSeparator: (line: string, index: number) => boolean): string[][] {
  const parts: string[][] = [[]];
  lines.forEach((line, i) => {
    if (isSeparator(line, i)) parts.push([]);
    else parts.at(-1)?.push(line);
  });
  return parts;
}

/** Splits lines by headings of exactly `level`; each section is split further into `children`. */
export function splitSections(lines: string[], level: number): Section[] {
  const mark = `${"#".repeat(level)} `;
  const sections: Section[] = [{ line: null, heading: "", lines: [], children: [] }];
  eachLine(lines, (line, inCode) => {
    if (!inCode && line.startsWith(mark)) {
      sections.push({ line: line.trimEnd(), heading: line.slice(mark.length).trim(), lines: [], children: [] });
    } else {
      sections.at(-1)?.lines.push(line);
    }
  });
  if (level < DEEPEST_HEADING) {
    for (const section of sections) {
      const [own, ...children] = splitSections(section.lines, level + 1);
      section.lines = own?.lines ?? [];
      // Headings of a skipped level ("####" right under "##") are children too.
      section.children = [...(own?.children ?? []), ...children];
    }
  }
  return sections;
}

/** The section as it is in the source, with its heading and children. */
export function sectionMarkdown(section: Section): string {
  return [section.line ?? "", joinLines(section.lines), ...section.children.map(sectionMarkdown)]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** The section and all sections under it, in the order of the text. */
export function flattenSection(section: Section): Section[] {
  return [section, ...section.children.flatMap(flattenSection)];
}

/** Splits lines into paragraphs and top-level list items, without "---" lines and empty items. A nested list belongs to its item. */
export function parseBlocks(lines: string[]): Block[] {
  const blocks: { kind: Block["kind"]; lines: string[] }[] = [];
  let open: { kind: Block["kind"]; lines: string[] } | null = null;
  let afterBlank = false;
  let wasInCode = false;
  eachLine(lines, (line, inCode) => {
    if (!inCode && THEMATIC_BREAK.test(line)) {
      open = null;
      return;
    }
    if (line.trim() === "" && !inCode) {
      afterBlank = true;
      // A blank line ends a paragraph; an item may go on with an indented line.
      if (open?.kind === "text") open = null;
      return;
    }
    const startsItem = !inCode && ITEM.test(line);
    const continues = open !== null && !startsItem && (!afterBlank || wasInCode || /^\s/.test(line));
    if (continues) {
      if (afterBlank) open?.lines.push("");
      open?.lines.push(line);
    } else {
      open = { kind: startsItem ? "item" : "text", lines: [line] };
      blocks.push(open);
    }
    afterBlank = false;
    wasInCode = inCode;
  });
  return blocks
    .map(({ kind, lines: own }) => ({ kind, raw: joinLines(own) }))
    .filter(({ raw }) => !EMPTY_ITEM.test(raw));
}

/**
 * Text without Markdown marks: emphasis and code marks go, a link becomes "text (url)". List marks stay.
 * Code is taken out first, so that marks inside it are kept; U+E000 (private use) marks its place.
 */
export function plainText(markdown: string): string {
  const code: string[] = [];
  return markdown
    .replace(/^\s*(```|~~~).*$\n?/gm, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`([^`\n]+)`/g, (_, inner: string) => `\uE000${code.push(inner) - 1}\uE000`)
    .replace(/!?\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g, (_, text: string, url: string) =>
      url === text || url === `mailto:${text}` ? text : `${text} (${url})`,
    )
    .replace(/\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/g, "$1")
    .replace(/(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => code[Number(i)] ?? "")
    .trim();
}

/** The plain text of a list item: its mark goes and nested lines move left by the width of the mark. */
export function itemText(raw: string): string {
  const mark = ITEM.exec(raw)?.[0].length ?? 0;
  const [first = "", ...rest] = raw.split("\n");
  const indent = new RegExp(`^\\s{0,${mark}}`);
  return plainText([first.slice(mark), ...rest.map((line) => line.replace(indent, ""))].join("\n"));
}

/** Whether a paragraph only introduces the list after it, for example "Key challenges:". */
export function isLeadIn(block: Block, next: Block | undefined): boolean {
  return block.kind === "text" && next?.kind === "item" && plainText(block.raw).endsWith(":");
}
