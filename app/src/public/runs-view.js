// Pure logic of the runs page: URL state, filters, grouping and labels. No DOM, so it is tested in Node.

/** @import { RunState, RunView } from "../../../vacancy-reader/src/run-view/index.ts" */

/**
 * @typedef {object} ViewState
 * @property {"site" | "flat"} view Grouped by site, or one flat list.
 * @property {RunState[]} statuses Statuses to show; empty means all.
 * @property {boolean} noRule Only runs whose extraction recorded that the site has no rule.
 */

/** @type {readonly RunState[]} */
export const STATUSES = [
  "queued",
  "running",
  "succeeded",
  "http_error",
  "timeout",
  "failed",
  "crashed",
  "unreadable",
];

/**
 * Reads the view from a URL query, e.g. `?view=flat&status=failed,crashed&rule=none`. Unknown values are ignored.
 * @param {string} search
 * @returns {ViewState}
 */
export function parseState(search) {
  const query = new URLSearchParams(search);
  const wanted = query.getAll("status").flatMap((value) => value.split(","));
  return {
    view: query.get("view") === "flat" ? "flat" : "site",
    statuses: STATUSES.filter((status) => wanted.includes(status)),
    noRule: query.get("rule") === "none",
  };
}

/**
 * The URL query of a view; empty for the default view.
 * @param {ViewState} state
 */
export function formatState(state) {
  const parts = [];
  if (state.view === "flat") parts.push("view=flat");
  if (state.statuses.length > 0) parts.push(`status=${state.statuses.join(",")}`);
  if (state.noRule) parts.push("rule=none");
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/**
 * The rule filter uses the recorded value only: a run that was not extracted says nothing about a missing rule.
 * @param {RunView[]} runs
 * @param {ViewState} state
 */
export function filterRuns(runs, state) {
  return runs.filter(
    (run) =>
      (state.statuses.length === 0 || state.statuses.includes(run.status)) && (!state.noRule || run.recordedHasRule === false),
  );
}

/**
 * Groups runs by site and keeps their order, so with runs newest first the site with the newest run is first.
 * @param {RunView[]} runs
 * @returns {{ site: string, hasRule: boolean, runs: RunView[] }[]}
 */
export function groupBySite(runs) {
  /** @type {Map<string, RunView[]>} */
  const groups = new Map();
  for (const run of runs) {
    const group = groups.get(run.site);
    if (group) group.push(run);
    else groups.set(run.site, [run]);
  }
  return [...groups].map(([site, group]) => ({ site, hasRule: group.some((run) => run.siteHasRule), runs: group }));
}

/**
 * Whether the site had a rule for this run.
 * @param {RunView} run
 */
export function ruleLabel(run) {
  if (run.hasRule) return "Has rule";
  return run.siteHasRule ? "No rule (added since)" : "No rule";
}

/**
 * How the vacancy was extracted, in words.
 * @param {RunView} run
 */
export function extractionLabel(run) {
  const { extraction } = run;
  if (!extraction) return "Not extracted";
  switch (extraction.status) {
    case "running":
      return "Extracting…";
    case "succeeded":
      return extraction.method === "llm" ? "Extracted by LLM" : "Extracted by rule";
    case "no_rule":
      return "Not extracted: no rule";
    case "failed":
      return extraction.method === "llm" ? "LLM extraction failed" : "Extraction failed";
    case "crashed":
      return "Extraction crashed";
  }
}

/**
 * The error to show in the list: of the fetch, else of the extraction. Only its first line; the run page has it all.
 * A missing rule is not repeated, the extraction label already says it.
 * @param {RunView} run
 */
export function runError(run) {
  const extractionError = run.extraction?.status === "no_rule" ? null : run.extraction?.error;
  return (run.error ?? extractionError)?.split("\n")[0] ?? null;
}

/** @param {number} number */
export function countRuns(number) {
  return `${number} ${number === 1 ? "run" : "runs"}`;
}

/** @param {number} value */
function pad(value) {
  return String(value).padStart(2, "0");
}

/**
 * Local date and time, e.g. `2026-10-24 15:30:12`.
 * @param {string} iso
 */
export function formatDate(iso) {
  const date = new Date(iso);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** @param {number} bytes */
export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
