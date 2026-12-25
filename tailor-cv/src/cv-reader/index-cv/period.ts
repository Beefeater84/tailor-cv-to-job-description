// Periods and roles of a project section.
import type { Period } from "../../contract/index.ts";

const MONTH = String.raw`\d{4}(?:-(?:0[1-9]|1[0-2]))?`;
const PERIOD = String.raw`${MONTH}(?:\s+[—–-]\s+(?:${MONTH}|present))?`;
const PERIOD_ONLY = new RegExp(String.raw`^(${MONTH})(?:\s+[—–-]\s+(${MONTH}|present))?$`);
const DATED_ROLE = new RegExp(String.raw`^([^()]+?)\s+\((?:[^()]+,\s+)?(${PERIOD})\)$`);
/** Between roles: "then", or a comma or "and" after the bracket with the dates. */
const ROLE_SEPARATOR = /(?<=\))\s*[,;]\s*(?:(?:then|and)\s+)?|(?<=\))\s+(?:then|and)\s+|,?\s+then\s+/;

/** A month as a sortable number; a year alone is its first month as a start and its last month as an end. */
export function monthKey(month: string, edge: "start" | "end"): number {
  if (month === "present") return Number.POSITIVE_INFINITY;
  const [year = "0", number = edge === "start" ? "1" : "12"] = month.split("-");
  return Number(year) * 12 + Number(number);
}

/** Reads "YYYY[-MM] — YYYY[-MM]", "YYYY[-MM] — present" or one "YYYY[-MM]"; null when it is anything else. */
export function parsePeriod(text: string): Period | null {
  const match = PERIOD_ONLY.exec(text.trim());
  if (!match?.[1]) return null;
  const period = { start: match[1], end: match[2] ?? match[1] };
  return monthKey(period.start, "start") <= monthKey(period.end, "end") ? period : null;
}

export interface DatedTitle {
  title: string;
  period: Period;
}

/**
 * The roles of a project section, most recent first. One role with the period of the project, unless the line gives
 * every role its own dates: "Tech Lead (Hub, 2023 — 2024), then Senior Developer (Vault, 2024 — present)".
 * `readable` is false when the line has dates that cannot be given to its roles; then it is kept whole.
 */
export function parseRoles(text: string, projectPeriod: Period): { roles: DatedTitle[]; readable: boolean } {
  const roles: DatedTitle[] = [];
  for (const part of text.split(ROLE_SEPARATOR)) {
    const match = DATED_ROLE.exec(part);
    const period = match?.[2] ? parsePeriod(match[2]) : null;
    if (!match?.[1] || !period) {
      return { roles: [{ title: text, period: projectPeriod }], readable: !/\d{4}/.test(text) };
    }
    roles.push({ title: match[1], period });
  }
  return { roles: roles.sort(byMostRecent), readable: true };
}

/** Sorts by end, then by start, the latest first. */
export function byMostRecent(a: { period: Period }, b: { period: Period }): number {
  const end = compare(monthKey(b.period.end, "end"), monthKey(a.period.end, "end"));
  return end || compare(monthKey(b.period.start, "start"), monthKey(a.period.start, "start"));
}

function compare(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/** One period over two that overlap, whatever their order; null when there is time between them. */
export function mergePeriods(a: Period, b: Period): Period | null {
  const overlap =
    monthKey(a.start, "start") <= monthKey(b.end, "end") && monthKey(b.start, "start") <= monthKey(a.end, "end");
  if (!overlap) return null;
  // "2022" and "2022-01" are the same start: the exact one stays.
  const pick = (edge: "start" | "end", order: number): string => {
    const difference = compare(monthKey(a[edge], edge), monthKey(b[edge], edge)) * order;
    if (difference === 0) return a[edge].length >= b[edge].length ? a[edge] : b[edge];
    return difference < 0 ? a[edge] : b[edge];
  };
  return { start: pick("start", 1), end: pick("end", -1) };
}
