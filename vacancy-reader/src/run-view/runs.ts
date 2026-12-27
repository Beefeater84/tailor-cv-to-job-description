// Read-only view of the run folders for the runs page. Everything in a run folder is untrusted data.
import { readdir } from "node:fs/promises";
import { stripVTControlCharacters } from "node:util";
import { getJob, JOB_ID_PATTERN, jobDir, parseHttpUrl } from "../fetch/jobs.ts";
import type { ExtractionState, JobState, JobStatus } from "../fetch/jobs.ts";
import { findRulePath } from "../match.ts";
import type { ExtractionMethod } from "../rules/types.ts";
import { siteKey } from "../site.ts";
import { isRealFolder, listFiles, readListedFile, retryBusy } from "./files.ts";
import type { FileEntry } from "./files.ts";

/** `unreadable`: status.json exists but is not a valid job status. Only the page uses this state. */
export type RunState = JobState | "unreadable";

export interface RunView {
  id: string;
  status: RunState;
  /** URL as stored (may be any text), or null when status.json is unreadable. */
  url: string | null;
  /** The URL when it is http or https, so it is safe to use as a link; otherwise null. */
  link: string | null;
  site: string;
  createdAt: string;
  finishedAt: string | null;
  httpStatus: number | null;
  error: string | null;
  /** `has_rule` recorded by the extraction, or null when no extraction got to the rule lookup. */
  recordedHasRule: boolean | null;
  /** The recorded value, else whether the site has a rule now. */
  hasRule: boolean;
  /** Whether the site has a rule now. */
  siteHasRule: boolean;
  /** Null when no extraction has run. */
  extraction: { status: ExtractionState; method: ExtractionMethod | null; error: string | null } | null;
}

export interface RunDetails {
  run: RunView;
  /** Absolute path of the run folder. */
  folder: string;
  files: FileEntry[];
}

/** How many runs are read at the same time; reading all at once runs out of file handles with thousands of runs. */
const READ_BATCH = 64;

type RuleLookup = (site: string) => Promise<boolean>;

const JOB_STATES: readonly string[] = [
  "queued",
  "running",
  "succeeded",
  "http_error",
  "timeout",
  "failed",
  "crashed",
] satisfies JobState[];

const EXTRACTION_STATES: readonly string[] = [
  "running",
  "succeeded",
  "no_rule",
  "failed",
  "crashed",
] satisfies ExtractionState[];

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? stripVTControlCharacters(value).trim() : null;
}

/** An ISO timestamp, or null when the value is not a date. */
function timestamp(value: unknown): string | null {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Site and creation time taken from a job id (local time), for a run whose status.json does not give them. */
function fromJobId(id: string): { site: string; createdAt: string } {
  const [, year, month, day, hour, minute, second, site = ""] = JOB_ID_PATTERN.exec(id) ?? [];
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return { site, createdAt: Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString() };
}

function httpUrl(value: string | null): URL | null {
  try {
    return value === null ? null : parseHttpUrl(value);
  } catch {
    return null;
  }
}

function extractionView(value: unknown): RunView["extraction"] {
  if (typeof value !== "object" || value === null) return null;
  const { status, method, error } = value as Record<string, unknown>;
  if (typeof status !== "string" || !EXTRACTION_STATES.includes(status)) return null;
  return {
    status: status as ExtractionState,
    method: method === "rule" || method === "llm" ? method : null,
    error: text(error),
  };
}

async function unreadableRun(id: string, reason: string, hasRuleNow: RuleLookup): Promise<RunView> {
  const { site, createdAt } = fromJobId(id);
  const hasRule = await hasRuleNow(site);
  return {
    id,
    status: "unreadable",
    url: null,
    link: null,
    site,
    createdAt,
    finishedAt: null,
    httpStatus: null,
    error: `status.json cannot be read: ${reason}`,
    recordedHasRule: null,
    hasRule,
    siteHasRule: hasRule,
    extraction: null,
  };
}

async function runView(id: string, job: JobStatus, hasRuleNow: RuleLookup): Promise<RunView> {
  // The type is only a promise: the file can hold any JSON.
  const stored = job as unknown as Record<string, unknown>;
  if (typeof stored.status !== "string" || !JOB_STATES.includes(stored.status)) {
    return unreadableRun(id, "it has no known status", hasRuleNow);
  }
  const url = text(stored.url);
  const link = httpUrl(url);
  const fallback = fromJobId(id);
  const extraction = extractionView(stored.extraction);
  const site = text(job.extraction?.site) ?? (link ? siteKey(link) : fallback.site);
  const siteHasRule = await hasRuleNow(site);
  // `has_rule` is a placeholder (false) until the extraction has looked the rule up.
  const ruleKnown = extraction !== null && (extraction.method !== null || extraction.status === "no_rule");
  // Runs made before the field existed have none: nothing was recorded.
  const hasRuleField: unknown = job.extraction?.has_rule;
  const recordedHasRule = ruleKnown && typeof hasRuleField === "boolean" ? hasRuleField : null;
  return {
    id,
    status: stored.status as JobState,
    url,
    link: link?.href ?? null,
    site,
    createdAt: timestamp(stored.createdAt) ?? fallback.createdAt,
    finishedAt: timestamp(stored.finishedAt),
    httpStatus: typeof stored.httpStatus === "number" ? stored.httpStatus : null,
    error: text(stored.error),
    recordedHasRule,
    hasRule: recordedHasRule ?? siteHasRule,
    siteHasRule,
    extraction,
  };
}

/** Looks every site up once, however many runs it has. */
function ruleLookup(): RuleLookup {
  const known = new Map<string, Promise<boolean>>();
  return (site) => {
    const result = known.get(site) ?? findRulePath(site).then((path) => path !== null);
    known.set(site, result);
    return result;
  };
}

async function readRun(id: string, runsDir: string, hasRuleNow: RuleLookup): Promise<RunView | null> {
  let job: JobStatus | null;
  try {
    job = await retryBusy(() => getJob(id, runsDir));
  } catch (error) {
    return unreadableRun(id, error instanceof Error ? error.message : String(error), hasRuleNow);
  }
  return job && runView(id, job, hasRuleNow);
}

/** Maps items in order, at most `size` at the same time. */
export async function mapInBatches<T, R>(items: T[], size: number, map: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(...(await Promise.all(items.slice(start, start + size).map(map))));
  }
  return results;
}

/** All runs, newest first. A folder that is not named like a job or has no status.json yet is not a run. */
export async function listRuns(runsDir: string): Promise<RunView[]> {
  let ids: string[];
  try {
    const entries = await readdir(runsDir, { withFileTypes: true });
    ids = entries.filter((entry) => entry.isDirectory() && JOB_ID_PATTERN.test(entry.name)).map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const hasRuleNow = ruleLookup();
  const runs = await mapInBatches(ids, READ_BATCH, (id) => readRun(id, runsDir, hasRuleNow));
  return runs
    .filter((run) => run !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** Folder of a run, or null when the id is not a job id or there is no such folder. */
export async function findRunFolder(id: string, runsDir: string): Promise<string | null> {
  if (!JOB_ID_PATTERN.test(id)) return null;
  const folder = jobDir(id, runsDir);
  return (await isRealFolder(folder)) ? folder : null;
}

/** Content of a file of a run, or null when there is no such run or no such file in the listing of its folder. */
export async function readRunFile(id: string, name: string, runsDir: string): Promise<Buffer | null> {
  const folder = await findRunFolder(id, runsDir);
  return folder ? readListedFile(folder, name) : null;
}

/** One run with its files, or null when there is no such run. */
export async function getRunDetails(id: string, runsDir: string): Promise<RunDetails | null> {
  const folder = await findRunFolder(id, runsDir);
  const run = folder && (await readRun(id, runsDir, ruleLookup()));
  return run ? { run, folder, files: await listFiles(folder) } : null;
}
