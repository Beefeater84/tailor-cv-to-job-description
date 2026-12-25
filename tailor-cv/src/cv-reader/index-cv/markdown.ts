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

const FENCE = /^\s*(```|~~~)/;
const ITEM = /^([-*+]|\d+[.)])\s+/;

/** Calls `visit` for each line and says whether the line is inside a fenced code block (the fences included). */
function eachLine(lines: string[], visit: (line: string, inCode: boolean, index: number) => void): void {
  let fence: string | null = null;
  lines.forEach((line, i) => {
    const mark = FENCE.exec(line)?.[1] ?? null;
    visit(line, fence !== null || mark !== null, i);
    if (mark === null) return;
    if (fence === null) fence = mark;
    else if (fence === mark) fence = null;
  });
}

/** Removes blank lines at both ends and joins the rest. */
export function joinLines(lines: string[]): string {
  return lines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

/** Splits the file into pages: a "---" line starts a new page when the next text line is a first-level heading. */
export function splitPages(text: string): string[][] {
  const lines = text.split("\n");
  const starts = [0];
  eachLine(lines, (line, inCode, i) => {
    if (inCode || line.trim() !== "---") return;
    const next = lines.slice(i + 1).find((following) => following.trim() !== "");
    if (next?.startsWith("# ")) starts.push(i + 1);
  });
  return starts.map((start, i) => {
    const next = starts[i + 1];
    return lines.slice(start, next === undefined ? undefined : next - 1);
  });
}

/** Splits lines by headings of exactly `level`; each section is split further into `children`, down to level 3. */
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
  if (level < 3) {
    for (const section of sections) {
      const [own, ...children] = splitSections(section.lines, level + 1);
      section.lines = own?.lines ?? [];
      section.children = children;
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

/** Splits lines into paragraphs and top-level list items. A nested list belongs to its item. */
export function parseBlocks(lines: string[]): Block[] {
  const blocks: { kind: Block["kind"]; lines: string[] }[] = [];
  let open: { kind: Block["kind"]; lines: string[] } | null = null;
  let afterBlank = false;
  let wasInCode = false;
  eachLine(lines, (line, inCode) => {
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
  return blocks.map(({ kind, lines: own }) => ({ kind, raw: joinLines(own) }));
}

/**
 * Text without Markdown marks: emphasis and code marks go, a link becomes "text (url)". List marks stay.
 * Code is taken out first, so that marks inside it are kept; U+E000 (private use) marks its place.
 */
export function plainText(markdown: string): string {
  const code: string[] = [];
  return markdown
    .replace(/^\s*(```|~~~).*$\n?/gm, "")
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
