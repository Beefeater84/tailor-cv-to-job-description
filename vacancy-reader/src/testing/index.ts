// Helpers for tests: synthetic run folders (never the real runs/).
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { jobDir, runningExtraction, writeStatus } from "../fetch/jobs.ts";
import type { ExtractionResult, JobStatus } from "../fetch/jobs.ts";

export function jobStatus(id: string, change: Partial<JobStatus> = {}): JobStatus {
  return {
    id,
    url: "https://no-rule.example/job/1",
    finalUrl: null,
    httpStatus: 200,
    status: "succeeded",
    error: null,
    createdAt: "2026-10-24T10:00:00.000Z",
    startedAt: "2026-10-24T10:00:01.000Z",
    finishedAt: "2026-10-24T10:00:02.000Z",
    pid: null,
    options: { waitFor: null, headed: false, timeoutMs: 60_000 },
    ...change,
  };
}

export function extraction(change: Partial<ExtractionResult>): ExtractionResult {
  return { ...runningExtraction(), finishedAt: "2026-10-24T10:00:03.000Z", ...change };
}

export async function makeRun(
  runsDir: string,
  id: string,
  change: Partial<JobStatus> = {},
  files: Record<string, string> = {},
): Promise<void> {
  await mkdir(jobDir(id, runsDir), { recursive: true });
  await writeStatus(jobStatus(id, change), runsDir);
  for (const [name, content] of Object.entries(files)) await writeFile(join(jobDir(id, runsDir), name), content);
}

export async function makeBrokenRun(runsDir: string, id: string, statusJson: string): Promise<void> {
  await mkdir(jobDir(id, runsDir), { recursive: true });
  await writeFile(join(jobDir(id, runsDir), "status.json"), statusJson);
}
