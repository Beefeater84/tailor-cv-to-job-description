// Checks what the agent returns against the text of the CV: quotes, names, dates and addresses.
import type { Period } from "../../contract/index.ts";
import { monthKey } from "../month.ts";

const LETTER = String.raw`\p{L}`;
const WORD = String.raw`\p{L}\p{N}`;

/** The same text for the same characters: ligatures, typographic quotes and dashes, bullets and spaces are made equal. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/[•▪■◦●○‣∙◆➢✓]/g, " ")
    .replace(/[^\S\n]*\n\s*/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * Whether the text has the passage, as whole words. White space is all the same, and a word the PDF breaks over two
 * lines ("devel-" / "opment") matches with and without the hyphen.
 */
export function contains(text: string, passage: string, options: { ignoreCase?: boolean } = {}): boolean {
  const characters = [...normalizeText(passage).replace(/\s+/g, " ")];
  if (!characters.some((character) => new RegExp(`[${WORD}]`, "u").test(character))) return false;
  const letter = new RegExp(LETTER, "u");
  const pattern = characters
    .map((character, i) => {
      if (character === " ") return String.raw`\s+`;
      if (character === "-") return String.raw`-\s*`;
      const broken = letter.test(character) && letter.test(characters[i + 1] ?? "");
      return escape(character) + (broken ? String.raw`(?:-\n)?` : "");
    })
    .join("");
  // "C" is not in "C++" or "C#", and "Java" is not in "JavaScript".
  const start = `(?<![${WORD}])(?=[${WORD}])|(?![${WORD}])`;
  const end = `(?<=[${WORD}])(?![${WORD}+#])|(?<![${WORD}])`;
  return new RegExp(`(?:${start})${pattern}(?:${end})`, options.ignoreCase ? "iu" : "u").test(normalizeText(text));
}

/** An address without what a CV leaves out: "https://www.linkedin.com/in/a/" is "linkedin.com/in/a". */
const bareAddress = (url: string): string => url.replace(/^(?:https?:\/\/|mailto:)/i, "").replace(/^www\./i, "").replace(/\/$/, "");

export function containsAddress(text: string, url: string): boolean {
  return contains(text, bareAddress(url), { ignoreCase: true });
}

/** Phones are compared by digits: "+1 (555) 010-0199" is "+15550100199". */
export function containsPhone(text: string, phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 5 && text.replace(/\D/g, "").includes(digits);
}

const LOCALES = "en de fr es it pt nl pl cs sk da nb sv fi hu ro tr bg ru uk".split(" ");

/** The names of each month in the languages above, long and short, alone and next to a day. */
const MONTH_NAMES: string[] = Array.from({ length: 12 }, (_, month) => {
  const names = new Set<string>(month === 8 ? ["sept"] : []);
  for (const locale of LOCALES) {
    for (const style of ["long", "short"] as const) {
      for (const day of [undefined, "numeric"] as const) {
        const format = new Intl.DateTimeFormat(locale, { month: style, day, timeZone: "UTC" });
        const name = format.formatToParts(Date.UTC(2020, month, 15)).find((part) => part.type === "month")?.value;
        if (name && /^\p{L}{3,}\.?$/u.test(name)) names.add(name.replace(/\.$/, "").toLowerCase());
      }
    }
  }
  return `(?<!${LETTER})(?:${[...names].map((name) => escape(name.normalize("NFKC"))).join("|")})(?!${LETTER})`;
});

const oneLine = (text: string): string => normalizeText(text).replace(/\s+/g, " ");

/** Whether a quote gives the date "YYYY" or "YYYY-MM", in digits or with the name of the month. */
export function containsDate(quote: string, date: string): boolean {
  const text = oneLine(quote);
  const [year = "", month] = date.split("-");
  const full = String.raw`(?<!\d)${year}(?!\d)`;
  const short = String.raw`'${year.slice(2)}(?!\d)`;
  const has = (pattern: string): boolean => new RegExp(pattern, "iu").test(text);
  if (month === undefined) return has(`${full}|${short}`) || has(String.raw`(?<![\d/.])\d{1,2}[/.]${year.slice(2)}(?![\d/.])`);
  const name = MONTH_NAMES[Number(month) - 1] ?? "";
  const number = `0?${Number(month)}`;
  return [
    // "Mar 2021", "March 5, 2021", and "Mar" in "Mar - Jun 2021": the next year after the name is this one.
    String.raw`${name}(?:(?!\d{4}|'\d\d).){0,25}(?:${full}|${short})`,
    String.raw`${full}[\s,.]{1,3}${name}`,
    String.raw`(?<!\d)${number}\s?[./-]\s?${year}(?!\d)`,
    String.raw`(?<!\d)${year}[./-]${number}(?!\d|[./]\d{4})`,
    String.raw`(?<![\d/.])${number}[/.]'?${year.slice(2)}(?![\d/.])`,
  ].some(has);
}

const PRESENT =
  /(?<!\p{L})(?:present|now|current(?:ly)?|today|ongoing|to date|since|heute|aktuell|jetzt|laufend|seit|aujourd'hui|depuis|actual(?:idad|mente)?|presente|atual|oggi|heden|obecnie|nadal|настоящее|н\. ?в|сейчас|теперішній|зараз)(?!\p{L})/iu;

/** Whether a quote says that a period goes on: a word for "present", or a dash after the start with no date behind it. */
function containsPresent(quote: string, start: string): boolean {
  const text = oneLine(quote);
  return PRESENT.test(text) || new RegExp(String.raw`${start.slice(0, 4)}\s?-(?!.{0,25}\d{4})`, "u").test(text);
}

/** What is wrong with a period of an item, given its quote; null when the quote backs it. */
export function periodProblem(period: Period, quote: string): string | null {
  const { start, end } = period;
  if (monthKey(start, "start") > monthKey(end, "end")) return "the period ends before it starts";
  if (!containsDate(quote, start)) return `the quote does not give the start "${start}"`;
  if (end === "present") return containsPresent(quote, start) ? null : 'the quote does not say that the period goes on ("present")';
  return containsDate(quote, end) ? null : `the quote does not give the end "${end}"`;
}

const NATIVE = /native|mother tongue|first language|bilingual|muttersprach|langue maternelle|natif|nativ[eoa]|matern[oa]|madrelingua|moedertaal|ojczyst|родной|рідна/iu;

/** Whether a quote gives a language level: the CEFR code itself, or a word for "native". */
export function containsLevel(quote: string, level: string): boolean {
  return level === "native" ? NATIVE.test(oneLine(quote)) : contains(quote, level, { ignoreCase: true });
}
