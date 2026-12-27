// The text for people. Titles, companies and messages come from outside, so they cannot control the terminal.
import type { FilterUse, FoundVacancy, SearchFilters } from "../contract/index.ts";
import { usd } from "../run/index.ts";
import type { RunView, SourceResult } from "../run/index.ts";

/** One line without control characters and without marks that turn the direction of the text; spaces at its start stay. */
export function safeLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu, " ");
}

export function plain(text: string): string {
  return safeLine(text).trim();
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function filterLines(filters: SearchFilters): string[] {
  const show = (value: unknown): string => {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "object" && value !== null) {
      const { min, max } = value as { min: number | null; max: number | null };
      return min === null ? `up to ${max}` : max === null ? `from ${min}` : `${min} to ${max}`;
    }
    return value === true ? "yes" : String(value);
  };
  return Object.entries(filters)
    .filter(([name, value]) => name !== "schema_version" && value !== null)
    .map(([name, value]) => `${name.padEnd(20)} ${plain(show(value))}`);
}

export function notApplied({ not_applied }: FilterUse): string[] {
  return not_applied ? [`  cannot filter by: ${not_applied.join(", ")} (no data)`] : [];
}

function countsOf({ run: { counts } }: RunView): string {
  if (!counts) return "nothing received";
  const { received, new: fresh, known, added, dropped, over_limit, skipped } = counts;
  const rare = [...(over_limit > 0 ? [`left out by the limit ${over_limit}`] : []), ...(skipped > 0 ? [`not readable ${skipped}`] : [])];
  return [`received ${received}`, `added to the group ${added}`, `already in the group ${fresh + known - added}`, `dropped by the filters ${dropped}`, ...rare].join(", ");
}

function costOf({ run: { max_cost_usd, cost_usd } }: RunView): string {
  if (max_cost_usd === 0) return "free";
  return cost_usd === null ? `costs at most ${usd(max_cost_usd)} USD` : `cost ${usd(cost_usd)} USD of at most ${usd(max_cost_usd)}`;
}

const PROGRESS_EVERY_MS = 2000;

/** Tells how the runs go on: a line when each starts, and then one every few seconds. */
export function progress(out: (line: string) => void): (view: RunView) => void {
  const toldAt = new Map<string, number>();
  return (view) => {
    const last = toldAt.get(view.run.id);
    if (last !== undefined && Date.now() - last < PROGRESS_EVERY_MS) return;
    toldAt.set(view.run.id, Date.now());
    out(`${view.run.source}: ${view.run.id}, ${costOf(view)}, ${countsOf(view)}`);
  };
}

export function runLines(view: RunView): string[] {
  const { run, status, since, warnings, can_continue } = view;
  return [
    `${run.id}  ${status}  ${costOf(view)}`,
    `  ${countsOf(view)}`,
    ...(since ? [`  only postings since ${since.slice(0, 10)}`] : []),
    ...notApplied(run.filter_use),
    ...warnings.map((warning) => `  warning: ${plain(warning)}`),
    ...(run.error ? [`  error: ${plain(run.error)}`] : []),
    ...(can_continue ? [`  to continue${run.max_cost_usd > 0 ? " without paying again" : ""}: npm run search:continue -- ${run.id}`] : []),
  ];
}

export function resultLines({ source, outcome, reason, run }: SourceResult): string[] {
  if (run) return runLines(run);
  return [`${source}  ${outcome.replace("_", " ")}`, ...(reason ? [`  ${plain(reason)}`] : [])];
}

/** A search has failed when a source it had to ask did not succeed. */
export function exitCode(results: SourceResult[]): number {
  return results.every(({ outcome }) => outcome === "succeeded" || outcome === "skipped") ? 0 : 1;
}

export function vacancyLines({ id, title, company, postings, salary, work_format }: FoundVacancy): string[] {
  const places = [...new Set(postings.flatMap(({ locations }) => locations?.map(({ text }) => text) ?? []))];
  const published = postings.flatMap(({ published_on }) => published_on ?? []).sort().at(-1);
  const pay = salary && `${[salary.min, salary.max].filter((end) => end !== null).join(" to ")} ${salary.currency} a ${salary.period}`;
  const facts = [places.slice(0, 5).join("; ") + (places.length > 5 ? ` and ${places.length - 5} more places` : ""), work_format?.replace("_", " "), pay, published && `published ${published}`];
  return [`${plain(title)}, ${plain(company.name)}`, `  ${id}`, `  ${plain(facts.filter(Boolean).join(" | ") || "no details")}`, `  ${postings[0]!.url}`];
}
