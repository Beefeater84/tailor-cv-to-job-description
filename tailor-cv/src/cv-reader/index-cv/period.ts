// Periods and roles of a project section.
import type { Period } from "../../contract/index.ts";

const MONTH = String.raw`\d{4}(?:-(?:0[1-9]|1[0-2]))?`;
const PERIOD = String.raw`${MONTH}(?:\s+[—–-]\s+(?:${MONTH}|present))?`;
const PERIOD_ONLY = new RegExp(String.raw`^(${MONTH})(?:\s+[—–-]\s+(${MONTH}|present))?$`);
const DATED_ROLE = new RegExp(String.raw`^(.+?)\s+\((?:.+,\s+)?(${PERIOD})\)$`);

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
 */
export function parseRoles(text: string, projectPeriod: Period): DatedTitle[] {
  const roles: DatedTitle[] = [];
  for (const part of text.split(/,?\s+then\s+/)) {
    const match = DATED_ROLE.exec(part);
    const period = match?.[2] ? parsePeriod(match[2]) : null;
    if (!match?.[1] || !period) return [{ title: text, period: projectPeriod }];
    roles.push({ title: match[1], period });
  }
  return roles.sort(byMostRecent);
}

/** Sorts by end, then by start, the latest first. */
export function byMostRecent(a: { period: Period }, b: { period: Period }): number {
  const end = compare(monthKey(b.period.end, "end"), monthKey(a.period.end, "end"));
  return end || compare(monthKey(b.period.start, "start"), monthKey(a.period.start, "start"));
}

function compare(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/** One period over two that overlap; null when there is time between them. */
export function mergePeriods(a: Period, b: Period): Period | null {
  const overlap =
    monthKey(a.start, "start") <= monthKey(b.end, "end") && monthKey(b.start, "start") <= monthKey(a.end, "end");
  if (!overlap) return null;
  return {
    start: monthKey(b.start, "start") < monthKey(a.start, "start") ? b.start : a.start,
    end: monthKey(b.end, "end") > monthKey(a.end, "end") ? b.end : a.end,
  };
}
