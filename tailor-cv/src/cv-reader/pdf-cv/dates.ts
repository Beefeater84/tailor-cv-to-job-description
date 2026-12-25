// The dates of a CV: finds single dates and ranges with their places, so that both ends of a period come from one range.
import type { Period } from "../../contract/index.ts";
import { monthKey } from "../../profile/month.ts";
import { overlaps } from "./backing.ts";
import type { Span } from "./backing.ts";

const LOCALES = "en de fr es it pt nl pl cs sk da nb sv fi hu ro tr bg ru uk".split(" ");

/** The months a name may mean, in the languages above, long and short, alone and next to a day. */
const MONTHS = new Map<string, Set<number>>([["sept", new Set([9])]]);
for (const locale of LOCALES) {
  for (const month of ["long", "short"] as const) {
    for (const day of [undefined, "numeric"] as const) {
      const format = new Intl.DateTimeFormat(locale, { month, day, timeZone: "UTC" });
      for (let number = 1; number <= 12; number++) {
        const part = format.formatToParts(Date.UTC(2020, number - 1, 15)).find(({ type }) => type === "month")?.value;
        const name = part?.replace(/\.$/, "").normalize("NFKC").toLowerCase() ?? "";
        if (/^\p{L}{3,}$/u.test(name)) MONTHS.set(name, (MONTHS.get(name) ?? new Set()).add(number));
      }
    }
  }
}

const NAME = `(?<!\\p{L})(?:${[...MONTHS.keys()].sort((a, b) => b.length - a.length).join("|")})(?!\\p{L})`;
const YEAR = String.raw`(?:19|20)\d{2}`;
const PRESENT = String.raw`(?<!\p{L})(?:present|now|current(?:ly)?|today|ongoing|date|heute|aktuell|jetzt|laufend|aujourd'hui|actual(?:idad|mente)?|presente|atual|oggi|heden|obecnie|nadal|nykyään|nykyinen|nykyhetki|jatkuu|nu|настоящее(?: время)?|н\. ?в\.?|сейчас|теперішній(?: час)?|зараз)(?!\p{L})`;
/** "г." after a year in Russian, "r." in Polish. */
const YEAR_WORD = String.raw`(?:\s?(?:гг?\.?|год[ау]?|році|року|р\.|r\.|roku)(?!\p{L}))?`;
const DAY = String.raw`(?:(?<!\d)\d{1,2}(?:st|nd|rd|th|\.)?\s(?:de\s)?)?`;
const DATE = [
  String.raw`(?<!\d)\d{1,2}[./-]\d{1,2}[./-]${YEAR}(?!\d)`,
  String.raw`(?<!\d)(?:1[0-2]|0?[1-9])(?:\s?[./]\s?|-)${YEAR}(?!\d)`,
  String.raw`${DAY}${NAME}\.?,?\s?(?:(?:de|del|of)\s|/)?(?:\d{1,2}(?:st|nd|rd|th|\.)?,?\s)?(?:${YEAR}|'?\d{2})(?!\d|%)`,
  String.raw`(?<!\d)${YEAR}[./-](?:1[0-2]|0?[1-9])(?:[./-]\d{1,2})?(?!\d|[./]\d{4})`,
  String.raw`(?<!\d)${YEAR}[\s,.]{1,2}${NAME}(?!\.?\s?'?\d)`,
  String.raw`(?<!\d|\d[.,])${YEAR}(?!\d|[.,]\d)`,
  String.raw`(?<![\d/.])(?:1[0-2]|0?[1-9])/'?\d{2}(?![\d/%])`,
].join("|");
const TOKEN = new RegExp(`(?<date>(?:${DATE})${YEAR_WORD})|${PRESENT}`, "giu");
const DASH = String.raw`(?:[-=~→➔➜>]{1,3}|\.{2,3})`;
const SEPARATOR = String.raw`(?:\s*${DASH}\s*|\s+(?:to|until|till|through|bis|hasta|até|au|à|al|do|tot|по|до)\s+)`;
const BETWEEN = new RegExp(`^(?:${SEPARATOR}(?:to\\s|до\\s|по\\s)?)$`, "iu");
const MONTH_BEFORE = new RegExp(`(${NAME}|(?<![\\d./])(?:1[0-2]|0?[1-9]))\\.?${SEPARATOR}$`, "iu");
const ONWARDS = /^\s+(?:alkaen|lähtien|onwards?|och framåt)(?!\p{L})/iu;
const OPEN = new RegExp(`^\\s*${DASH}\\s*(?=\\n|$|\\))`, "u");
/** Text between two dates that is no separator the code knows, and too short to be about something else. */
const UNKNOWN_BETWEEN = /^(?!\s*(?:and|und|y|et|e|и|i|og|och|ja)\s*$)[^,;|·()&/]{1,14}$/iu;
const SINCE = /(?<!\p{L})(?:since|seit|depuis|desde|sinds|od|с|з|від)\s+$/iu;

/** One end of a range: the year and the months it may be; null when the text gives no month. */
interface Edge {
  year: number;
  months: Set<number> | null;
  /** The day and the month may be in either order. */
  eitherOrder?: boolean;
}

/** A date or a range in the text. A few forms have two readings: "2009-11" is a month or two years. */
export interface DateItem extends Span {
  readings: { from: Edge; to: Edge | "present" | null }[];
  /** A dash and a word the code does not know follow: the end may be written there. */
  unknownEnd: boolean;
}

const fullYear = (short: number): number => (short > (new Date().getFullYear() % 100) + 1 ? 1900 : 2000) + short;

/** Reads one date. `day` is set when a two-digit number may be a day and not a year. */
function readEdge(text: string): Edge & { short: boolean; withDay: boolean } {
  const name = new RegExp(NAME, "iu").exec(text)?.[0].toLowerCase();
  const long = /(?:19|20)\d{2}/.exec(text)?.[0];
  const rest = long ? text.replace(long, " ") : text;
  const numbers = rest.match(/\d{1,2}/g)?.map(Number) ?? [];
  if (name) {
    const year = long ? Number(long) : fullYear(numbers.at(-1) ?? 0);
    return { year, months: MONTHS.get(name) ?? null, short: !long && !text.includes("'"), withDay: long !== undefined && numbers.length > 0 };
  }
  const year = long ? Number(long) : fullYear(numbers[1] ?? 0);
  const [first = 0, second] = numbers;
  if (long && second !== undefined && !text.startsWith(long)) {
    // "31.03.2021" and "03/31/2021"; "01/02/2020" may be both, "01.02.2020" has the day first.
    const possible = text.includes(".") ? [second] : first > 12 ? [second] : second > 12 ? [first] : [first, second];
    const months = new Set(possible.filter((month) => month >= 1 && month <= 12));
    return { year, months: months.size > 0 ? months : null, eitherOrder: months.size > 1, short: false, withDay: true };
  }
  // "2021-03-05" is the third month, "03/21" has the year last.
  const month = numbers[0];
  const valid = month !== undefined && month >= 1 && month <= 12;
  return { year, months: valid ? new Set([month]) : null, short: false, withDay: false };
}

/** Every date and range of normalized text, in order. */
export function parseDates(text: string): DateItem[] {
  const tokens = [...text.matchAll(TOKEN)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
    date: match.groups?.date === undefined ? null : readEdge(match[0]),
  }));
  const items: DateItem[] = [];
  let unknownBefore = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token?.date) continue;
    const { date } = token;
    const next = tokens[i + 1];
    const gap = next ? text.slice(token.end, next.start) : "";
    const afterUnknown = unknownBefore;
    unknownBefore = false;
    const bothYears = /^\d{4}$/.test(token.text) && /^\d{4}$/.test(next?.text ?? "");
    const add = (start: number, end: number, readings: DateItem["readings"], unknownEnd = false): void => {
      items.push({ start, end, readings, unknownEnd: unknownEnd || afterUnknown });
    };

    if (next && (BETWEEN.test(gap) || (bothYears && gap === "/"))) {
      // "Mar 19 - May 20, 2021" has days, "Mar 19 - May 20" has years.
      const from = date.short && next.date?.withDay ? { ...date, year: next.date.year } : date;
      add(token.start, next.end, [{ from, to: next.date ?? "present" }]);
      i++;
      continue;
    }
    const tail = text.slice(token.end);
    const shortEnd = /^(\s*)(?:-{1,2}|\/)\s*'?(\d{2})(?![\d%+]|[.,/:-]\d)/.exec(tail);
    const endYear = shortEnd ? Math.floor(date.year / 100) * 100 + Number(shortEnd[2]) : 0;
    // "2019 - 20 developers" is not a range.
    const counts = shortEnd?.[1] !== "" && /^\s*\p{Ll}/u.test(tail.slice(shortEnd?.[0].length ?? 0));
    if (shortEnd && !date.short && /\d{4}$/.test(token.text) && endYear > date.year && endYear <= new Date().getFullYear() + 1 && !counts) {
      add(token.start, token.end + shortEnd[0].length, [{ from: date, to: { year: endYear, months: null } }]);
      continue;
    }
    const before = text.slice(0, token.start);
    const month = MONTH_BEFORE.exec(before);
    if (month?.[1] && date.months && !date.short && (/\D/.test(month[1]) || /^\d{1,2}\s?[./]/.test(token.text))) {
      const months = MONTHS.get(month[1].toLowerCase()) ?? new Set([Number(month[1])]);
      add(month.index, token.end, [{ from: { year: date.year, months }, to: date }]);
      continue;
    }
    if (date.short) continue;
    const since = SINCE.exec(before);
    if (since || OPEN.test(tail) || ONWARDS.test(tail)) {
      add(since?.index ?? token.start, token.end, [{ from: date, to: "present" }]);
      continue;
    }
    const twoYears = /^(\d{2})(\d{2})[-/](\d{2})$/.exec(token.text);
    const readings: DateItem["readings"] = [{ from: date, to: null }];
    if (twoYears && Number(twoYears[3]) > Number(twoYears[2])) {
      readings.push({ from: { year: date.year, months: null }, to: { year: Number(`${twoYears[1]}${twoYears[3]}`), months: null } });
    }
    unknownBefore = next?.date !== null && next !== undefined && gap.trim() !== "" && UNKNOWN_BETWEEN.test(gap) && (/[-→]/.test(gap) || !gap.includes("\n"));
    add(token.start, token.end, readings, unknownBefore || /^\s*-+\s*\p{L}/u.test(tail));
  }
  return items;
}

/** Whether a line has a date and nothing else. */
export function isDateLine(line: string): boolean {
  const items = parseDates(line);
  const rest = items.reduceRight((text, { start, end }) => text.slice(0, start) + text.slice(end), line);
  return items.length > 0 && !/[\p{L}\p{N}]/u.test(rest);
}

const fits = (date: string, edge: Edge): boolean => {
  const [year, month] = date.split("-").map(Number);
  return year === edge.year && (month === undefined || (edge.months?.has(month) ?? false));
};

const isUncertain = ({ readings }: DateItem): boolean =>
  readings.length > 1 ||
  readings.some(({ from, to }) => from.eitherOrder === true || (to !== null && to !== "present" && to.eitherOrder === true));

export type PeriodCheck =
  | { found: DateItem[]; uncertain: boolean }
  /** `unreadable`: the code cannot say what the text means, so the candidate is asked. */
  | { found: null; unreadable: boolean; reason: string };

/** Finds the period in the quotes. Both ends are of one range, and one date is a period only when the quotes have no other. */
export function findPeriod(text: string, dates: DateItem[], quotes: Span[], period: Period): PeriodCheck {
  const refuse = (reason: string, unreadable = false): PeriodCheck => ({ found: null, unreadable, reason });
  if (monthKey(period.start, "start") > monthKey(period.end, "end")) return refuse("the period ends before it starts");
  const near = dates.filter((item) => quotes.some((quote) => overlaps(item, quote)));
  if (near.length === 0) return refuse("the quotes have no date the code can read", true);
  const fitting = (item: DateItem): DateItem["readings"] =>
    item.readings.filter(({ from, to }) => {
      if (!fits(period.start, from)) return false;
      if (to === "present") return period.end === "present";
      if (to === null) return period.start === period.end && near.length === 1 && !item.unknownEnd;
      return period.end !== "present" && fits(period.end, to);
    });
  const found = near.filter((item) => fitting(item).length > 0);
  if (found.length > 0) return { found, uncertain: found.every(isUncertain) };
  const given = near.map((item) => `"${text.slice(item.start, item.end).replace(/\s+/g, " ")}"`).join(", ");
  // A year outside every date the code read is part of a form it does not know.
  const unread = quotes.some((quote) =>
    [...text.slice(quote.start, quote.end).matchAll(/(?<![\d.,])(?:19|20)\d{2}(?![\d.,]\d|\d)/g)].some(
      ({ index }) => !dates.some((item) => item.start <= quote.start + index && quote.start + index < item.end),
    ),
  );
  return refuse(
    `no one range in the quotes gives ${period.start} to ${period.end}: they have ${given}`,
    unread || near.some((item) => item.unknownEnd),
  );
}
