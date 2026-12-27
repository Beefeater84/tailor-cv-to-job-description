// Turns the text of a posting into the Markdown of a found vacancy. The set-up of the converter is a copy of the one in
// `vacancy-reader/src/rules/markdown.ts`, so that both modules give the same kind of text.
import TurndownService from "turndown";
import type { RawText } from "./source.ts";

/** The highest heading of a text gets this level. */
const TOP_HEADING_LEVEL = 3;

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

/** What is used of the element; the types of the browser are not loaded in this module. */
interface ParentElement {
  nodeName: string;
  children: ArrayLike<unknown>;
  getAttribute(name: string): string | null;
}

function createConverter(headingOffset: number): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    strongDelimiter: "**",
    emDelimiter: "_",
    codeBlockStyle: "fenced",
    hr: "---",
    // A plain newline: the default two-space hard break would leave trailing whitespace.
    br: "",
  });
  service.remove(["script", "style", "noscript", "template", "iframe"]);
  service.addRule("noImages", { filter: "img", replacement: () => "" });
  service.addRule("shiftedHeading", {
    filter: [...HEADINGS],
    replacement(content, node) {
      const text = content.replace(/\s+/g, " ").trim();
      if (!text) return "";
      const level = Math.min(6, Math.max(1, Number(node.nodeName.charAt(1)) + headingOffset));
      return `\n\n${"#".repeat(level)} ${text}\n\n`;
    },
  });
  service.addRule("compactListItem", {
    filter: "li",
    replacement(content, node) {
      const parent = node.parentNode as unknown as ParentElement | null;
      let prefix = "- ";
      if (parent?.nodeName === "OL") {
        const start = Number(parent.getAttribute("start") ?? "1");
        const index = Array.prototype.indexOf.call(parent.children, node);
        prefix = `${(Number.isFinite(start) ? start : 1) + index}. `;
      }
      const body = content.trim().replace(/\n/g, `\n${" ".repeat(prefix.length)}`);
      return prefix + body + (node.nextSibling ? "\n" : "");
    },
  });
  return service;
}

/** Plain spaces and newlines, no control or invisible characters. */
export function cleanCharacters(text: string): string {
  return (
    text
      .toWellFormed()
      .replace(/\r\n?|[\u2028\u2029]/g, "\n")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u2060\ufeff]/g, "")
      .replace(/[\u00a0\u202f]/g, " ")
  );
}

/** No whitespace at the end of a line, at most one blank line in a row. */
function tidy(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Tags that need no end tag: many of them in a row are not nested. */
const NOT_NESTING = new Set("area base br col dd dt embed hr img input li link meta option p source td th tr track wbr".split(" "));

/** Real vacancies have a few levels. The converter takes minutes for thousands of them. */
const MAX_DEPTH = 100;

function isTooDeep(html: string): boolean {
  let depth = 0;
  for (const [, end, name] of html.matchAll(/<(\/?)([a-z][a-z0-9]{0,20})/gi)) {
    if (NOT_NESTING.has(name!.toLowerCase())) continue;
    depth = end ? Math.max(0, depth - 1) : depth + 1;
    if (depth > MAX_DEPTH) return true;
  }
  return false;
}

/** The text between the tags, when the converter cannot be used. */
function withoutTags(html: string): string {
  return plainToMarkdown(html.replace(/<[^<>]*>/g, "\n"));
}

function htmlToMarkdown(html: string): string {
  const levels = [...html.matchAll(/<h([1-6])[\s>]/gi)].map(([, level]) => Number(level));
  const highest = levels.reduce((a, b) => Math.min(a, b), 7);
  return tidy(cleanCharacters(createConverter(highest === 7 ? 0 : TOP_HEADING_LEVEL - highest).turndown(html)));
}

const BULLET = /^(\s*)(?:[•●◦▪▫■□‣⁃∙·○➢➤►✓✔]\s*|[-*–—]\s+)(.*)$/u;

/** Bullets of any kind become `- `. Other lines keep their text; an indent would make them a code block. */
function plainToMarkdown(text: string): string {
  const lines: string[] = [];
  let inList = false;
  let openBullet = false;
  for (const line of cleanCharacters(text).split("\n")) {
    const trimmed = line.trim();
    if (openBullet && trimmed) {
      // The bullet was alone on its line, and its text is here.
      lines[lines.length - 1] += trimmed;
      openBullet = false;
      continue;
    }
    // A line of dashes is a rule, not a bullet.
    const [, indent = "", item] = /^[-*–—\s]+$/.test(line) && trimmed.length > 1 ? [] : (BULLET.exec(`${line} `) ?? []);
    if (item === undefined) {
      if (trimmed) inList = false;
      if (!openBullet) lines.push(trimmed);
      continue;
    }
    lines.push(`${inList && indent.length >= 2 ? "  " : ""}- ${item.trim()}`);
    inList = true;
    openBullet = item.trim() === "";
  }
  return tidy(lines.join("\n"));
}

/** The text as Markdown. It is empty only when the input has nothing but whitespace. */
export function toMarkdown({ format, value }: RawText): string {
  if (format === "html") {
    const markdown = (isTooDeep(value) ? "" : htmlToMarkdown(value)) || withoutTags(value);
    if (markdown) return markdown;
  }
  return plainToMarkdown(value) || value.trim();
}
