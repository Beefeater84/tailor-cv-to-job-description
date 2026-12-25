// Values computed from the profile each time and never stored (`profile-data.md`, "Computed, not stored").
import type { CandidateProfile, Period } from "../contract/index.ts";
import { byMostRecent, monthKey } from "./month.ts";

export interface Gap {
  /** The end of the job before and the start of the job after. */
  period: Period;
  /** Side projects and notes of the candidate with dates in it. */
  filled_by: string[] | null;
}

export interface ComputedFacts {
  /** The day the values are for, "YYYY-MM-DD". */
  today: string;
  /** All jobs together, overlaps counted once; null without jobs. With dates given as years it is a middle value. */
  total_years: number | null;
  /** Job ids in the order of the CV (EXP-01). */
  jobs_newest_first: string[] | null;
  /** Periods between jobs that are longer than the threshold (GAP-01). */
  gaps: Gap[] | null;
}

/** The month as a number, in the middle of its range when only the year is known. */
const middle = (month: string, today: number): number =>
  month === "present" ? today : (monthKey(month, "start") + monthKey(month, "end")) / 2;

/** `gapMonths`: a period between jobs counts as a gap when its shortest possible length is more than this. */
export function computeFacts(profile: CandidateProfile, { now, gapMonths }: { now: Date; gapMonths: number }): ComputedFacts {
  const today = now.toISOString().slice(0, 10);
  const thisMonth = monthKey(today.slice(0, 7), "start");
  const jobs = profile.jobs ?? [];
  const spans = jobs
    .flatMap(({ roles }) => roles.map(({ period }) => period))
    .sort((a, b) => monthKey(a.start, "start") - monthKey(b.start, "start"));

  let months = 0;
  let reached = Number.NEGATIVE_INFINITY;
  for (const { start, end } of spans) {
    // The last month counts too when both ends are months.
    const until = middle(end, thisMonth) + 1;
    months += Math.max(0, until - Math.max(reached, middle(start, thisMonth)));
    reached = Math.max(reached, until);
  }

  const gaps: Gap[] = [];
  let last: Period | undefined;
  for (const period of spans) {
    if (last && last.end !== "present" && monthKey(period.start, "start") - monthKey(last.end, "end") - 1 > gapMonths) {
      const gap: Period = { start: last.end, end: period.start };
      const inside = [...(profile.projects ?? []), ...(profile.period_notes ?? [])].filter(
        ({ period: own }) =>
          own && monthKey(own.start, "start") < monthKey(gap.end, "end") && monthKey(own.end, "end") > monthKey(gap.start, "start"),
      );
      gaps.push({ period: gap, filled_by: inside.length > 0 ? inside.map(({ id }) => id) : null });
    }
    if (!last || monthKey(period.end, "end") > monthKey(last.end, "end")) last = period;
  }

  // A job lasts from the start of its first role to the end of its last one.
  const ordered = jobs
    .map(({ id, roles }) => {
      const byStart = [...roles].sort((a, b) => monthKey(a.period.start, "start") - monthKey(b.period.start, "start"));
      return { id, period: { start: byStart[0]?.period.start ?? "", end: [...roles].sort(byMostRecent)[0]?.period.end ?? "" } };
    })
    .sort(byMostRecent);
  return {
    today,
    total_years: spans.length > 0 ? Math.floor(months / 12) : null,
    jobs_newest_first: ordered.length > 0 ? ordered.map(({ id }) => id) : null,
    gaps: gaps.length > 0 ? gaps : null,
  };
}
