// The HTML of the CV: one column, plain, A4. Every text is escaped; the page loads nothing.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { SEPARATOR } from "./layout.ts";
import type { Row, RowKind, Span } from "./layout.ts";

/** Millimetres. The report measures the pages with the same numbers. */
export const PAGE = { width: 210, height: 297, marginTop: 10, marginBottom: 10, marginSide: 12 };

/** Chromium cuts what stands over the page margins, such as the edge of a letter or a bullet. This part of the side margin is padding. */
const EDGE = 4;

const CSS = `
  @page { size: ${PAGE.width}mm ${PAGE.height}mm; margin: ${PAGE.marginTop}mm ${PAGE.marginSide - EDGE}mm ${PAGE.marginBottom}mm; }
  * { box-sizing: border-box; }
  html { font-variant-ligatures: none; hyphens: manual; }
  body { margin: 0; padding: 0 ${EDGE}mm; font-family: Carlito, Calibri, "Segoe UI", Arial, sans-serif; font-size: 9.5pt; line-height: 1.27; color: #1a1a1a; overflow-wrap: anywhere; }
  a { color: #1a4f8a; text-decoration: none; }
  h1 { font-size: 20pt; line-height: 1.2; margin: 0; letter-spacing: 0.2px; }
  h2 { font-size: 10.5pt; line-height: 1.27; letter-spacing: 0.8px; color: #1a4f8a; border-bottom: 1px solid #c9d6e6; padding-bottom: 1px; margin: 7px 0 3px; }
  h3 { font-size: 10.2pt; line-height: 1.27; margin: 0; }
  h1, h2, h3, .title, .position, .entry, p:has(+ ul) { break-after: avoid; }
  p, li, .row, h1, h2, h3 { break-inside: avoid; }
  p { margin: 0 0 2px; }
  ul { margin: 2px 0 4px; padding-left: 14px; }
  li { margin: 0 0 2px; }
  .title { font-size: 11.5pt; font-weight: 700; color: #1a4f8a; margin: 1px 0 3px; }
  .contacts { font-size: 9pt; color: #333; margin: 0; }
  .item { display: inline-block; max-width: 100%; }
  .row { display: flex; justify-content: space-between; align-items: baseline; }
  .row > :first-child { min-width: 0; }
  .right { flex: none; margin-left: 14px; font-size: 9pt; color: #444; white-space: nowrap; }
  .entry { margin-top: 4px; }
  h2 + .entry { margin-top: 2px; }
  .entry .more { font-size: 9.5pt; font-weight: 400; }
  .position { font-style: italic; margin: 0; }
  .position .right { font-style: normal; }
  .note { margin: 2px 0; }
`;

const FONT_FILES = ["400", "400-italic", "700"];

let fontCss: string | undefined;

/** The @font-face rules of Carlito with the font files inside, so that rendering needs neither network nor installed fonts. */
function fonts(): string {
  if (fontCss === undefined) {
    const folder = dirname(createRequire(import.meta.url).resolve("@fontsource/carlito/package.json"));
    fontCss = FONT_FILES.map((name) => readFileSync(join(folder, `${name}.css`), "utf8"))
      .join("\n")
      .replace(/src:[^;]*?url\(\.\/(files\/[\w.-]+\.woff2)\)[^;]*;/g, (_, file: string) => {
        const data = readFileSync(join(folder, file)).toString("base64");
        return `src: url(data:font/woff2;base64,${data}) format("woff2");`;
      })
      .replaceAll("font-display: swap", "font-display: block");
  }
  return fontCss;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Text for HTML content and attributes. Control characters, which cannot be printed, are left out. */
export function escapeHtml(text: string): string {
  return text
    .toWellFormed()
    .replace(/[^\P{Cc}\s]/gu, "")
    .replace(/[&<>"']/g, (character) => ENTITIES[character] ?? "");
}

function inner({ text, href }: Span): string {
  return href ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text);
}

/** Items that stay whole on a line when they can; the separator stays with the item before it. */
function items(spans: Span[]): string {
  const mark = SEPARATOR.trimEnd();
  return spans.map((span, i) => `<span class="item">${inner(span)}${i < spans.length - 1 ? mark : ""}</span>`).join(" ");
}

function entry([first, ...others]: Span[]): string {
  if (!first) return "";
  return `<h3>${inner(first)}${others.map((span) => `<span class="more">${SEPARATOR}${inner(span)}</span>`).join("")}</h3>`;
}

const CONTENT: Record<RowKind, (spans: Span[]) => string> = {
  name: (spans) => `<h1>${spans.map(inner).join(SEPARATOR)}</h1>`,
  title: (spans) => `<p class="title">${spans.map(inner).join(SEPARATOR)}</p>`,
  contacts: (spans) => `<p class="contacts">${items(spans)}</p>`,
  section: (spans) => `<h2>${spans.map(inner).join(SEPARATOR)}</h2>`,
  entry,
  position: (spans) => `<p class="position">${spans.map(inner).join(SEPARATOR)}</p>`,
  paragraph: (spans) => `<p>${spans.map(inner).join(SEPARATOR)}</p>`,
  note: (spans) => `<p class="note">${spans.map(inner).join(SEPARATOR)}</p>`,
  bullet: (spans) => `<li>${spans.map(inner).join(SEPARATOR)}</li>`,
  inline: (spans) => `<p>${items(spans)}</p>`,
};

function draw({ kind, spans, right }: Row): string {
  const content = CONTENT[kind](spans);
  const head = kind === "entry" || kind === "position" ? ` ${kind}` : "";
  if (right) return `<div class="row${head}">${content}<span class="right">${inner(right)}</span></div>`;
  return kind === "entry" ? `<div class="entry">${content}</div>` : content;
}

/** The whole document. The policy allows only the style and the font inside it. */
export function renderHtml(rows: Row[], title: string): string {
  const body = rows.map((row, i) => {
    const open = row.kind === "bullet" && rows[i - 1]?.kind !== "bullet" ? "<ul>" : "";
    const close = row.kind === "bullet" && rows[i + 1]?.kind !== "bullet" ? "</ul>" : "";
    return `${open}${draw(row)}${close}`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${escapeHtml(title)}</title>
<style>${fonts()}${CSS}</style>
</head>
<body>
${body.join("\n")}
</body>
</html>
`;
}
