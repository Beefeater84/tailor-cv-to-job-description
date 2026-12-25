// The order of months and periods of the profile.
import type { Period } from "../contract/index.ts";

/** A month as a sortable number; a year alone is its first month as a start and its last month as an end. */
export function monthKey(month: string, edge: "start" | "end"): number {
  if (month === "present") return Number.POSITIVE_INFINITY;
  const [year = "0", number = edge === "start" ? "1" : "12"] = month.split("-");
  return Number(year) * 12 + Number(number);
}

/** Sorts by end, then by start, the latest first. */
export function byMostRecent(a: { period: Period }, b: { period: Period }): number {
  const end = compare(monthKey(b.period.end, "end"), monthKey(a.period.end, "end"));
  return end || compare(monthKey(b.period.start, "start"), monthKey(a.period.start, "start"));
}

export function compare(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}
