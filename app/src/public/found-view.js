// Pure logic of the found list: choosing, searching and sorting vacancies, and the words of a row. No DOM, so it is
// tested in Node.
import { counted, formatWord } from "./search-view.js";

/** @import { FoundEntry, Mark } from "../found.ts" */

/** @typedef {{ mark: Mark, query: string, sort: "fit" | "similar" | "date" | "company", places?: Map<string, number> }} Choice `places`: of the vacancies in the order by fit or by similarity; one without a place comes last. */

/** @param {string} text */
const fold = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The day to sort by and to show. @param {FoundEntry} entry */
const dayOf = ({ published_on, first_seen_at }) => published_on ?? first_seen_at.slice(0, 10);

const compare = new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare;

/** The vacancies to show, in their order. Every word of the query must be in the title, the company or a place. @param {FoundEntry[]} entries @param {Choice} choice */
export function chooseFound(entries, { mark, query, sort, places = new Map() }) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const byDate = (/** @type {FoundEntry} */ a, /** @type {FoundEntry} */ b) => (dayOf(a) < dayOf(b) ? 1 : dayOf(a) > dayOf(b) ? -1 : 0);
  const placeOf = (/** @type {FoundEntry} */ { id }) => places.get(id) ?? places.size;
  return entries
    .filter((entry) => {
      if (entry.mark !== mark) return false;
      if (words.length === 0) return true;
      const text = fold([entry.title, entry.company, ...entry.places, entry.work_format && formatWord(entry.work_format)].join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => (sort === "company" ? compare(a.company, b.company) : sort === "fit" || sort === "similar" ? placeOf(a) - placeOf(b) : 0) || byDate(a, b));
}

/** @param {string} day `YYYY-MM-DD` @param {Date} now */
export function agoText(day, now) {
  const days = Math.max(0, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.parse(day)) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30.4)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** @param {NonNullable<FoundEntry["salary"]>} salary */
export function salaryText({ min, max, currency, period }) {
  const ends = [min, max].filter((end) => end !== null).map((end) => (end >= 10_000 ? `${Math.round(end / 1000)}k` : end.toLocaleString("en")));
  const sum = min !== null && max !== null && min !== max ? ends.join("–") : `${min === null ? "up to " : max === null ? "from " : ""}${ends[0]}`;
  return `${sum} ${currency} ${period === "hour" ? "an" : "a"} ${period}`;
}

/** @param {{ min: number | null, max: number | null }} range */
export const yearsText = ({ min, max }) => (max === null ? `${min}+ years` : min === null ? `up to ${counted(max, "year")}` : min === max ? counted(min, "year") : `${min}–${max} years`);

/** The facts of a row after the company. @param {FoundEntry} entry @param {Date} now */
export function factsOf({ places, work_format, salary, published_on, first_seen_at }, now) {
  return [
    places.length > 2 ? `${places[0]} and ${places.length - 1} more places` : places.join("; "),
    work_format && formatWord(work_format),
    salary && salaryText(salary),
    published_on ? agoText(published_on, now) : `found ${agoText(first_seen_at.slice(0, 10), now)}`,
  ].filter((fact) => fact !== null && fact !== "");
}

/** @typedef {{ kind: "heading" | "item" | "text", text: string }} Block */

/** The signs of Markdown are taken out; an address stays only where it is the text. @param {string} line */
function plainText(line) {
  return line
    .replace(/(?<!\\)\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, "$1")
    .replace(/(?<!\\)\*\*/g, "")
    .replace(/(?<![\\\p{L}\p{N}])_(?=\S)([^_]*[^_\s\\])_(?![\p{L}\p{N}])/gu, "$1")
    .replace(/(?<!\\)`/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The Markdown of a description as blocks of plain text. @param {string} markdown @returns {Block[]} */
export function textBlocks(markdown) {
  /** @type {Block[]} */
  const blocks = [];
  let isOpen = false;
  for (const line of markdown.split("\n")) {
    const [, mark = "", rest = ""] = /^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?)?(.*)$/.exec(line) ?? [];
    const text = /^\s*(?:-{3,}|\*{3,}|`{3}.*)$/.test(line) ? "" : plainText(rest);
    const last = blocks.at(-1);
    if (text === "") isOpen = false;
    else if (mark === "" && isOpen && last && last.kind !== "heading") last.text += last.kind === "text" ? `\n${text}` : ` ${text}`;
    else {
      const isBold = mark === "" && /^\*\*[^*]+\*\*:?$/.test(rest.trim()) && text.length < 80;
      blocks.push({ kind: mark.startsWith("#") || isBold ? "heading" : /^(?:[-*+]|\d+\.)\s/.test(mark) ? "item" : "text", text });
      isOpen = true;
    }
  }
  return blocks;
}
