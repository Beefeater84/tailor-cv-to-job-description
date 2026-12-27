// Reading run folders for the page: order, states, rule flag, broken and hostile status.json.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { JobStatus } from "../fetch/jobs.ts";
import { extraction, makeBrokenRun, makeRun } from "../testing/index.ts";
import { listRuns, mapInBatches } from "./runs.ts";
import type { RunView } from "./runs.ts";

const root = await mkdtemp(join(tmpdir(), "vacancy-reader-ui-runs-"));
after(() => rm(root, { recursive: true, force: true }));

let folders = 0;
async function newRunsDir(): Promise<string> {
  const dir = join(root, String(folders++));
  await mkdir(dir);
  return dir;
}

async function single(change: Partial<JobStatus>): Promise<RunView> {
  const dir = await newRunsDir();
  await makeRun(dir, "20261024-120000-no-rule.example-0001", change);
  const [run] = await listRuns(dir);
  assert.ok(run);
  return run;
}

/** Pid of a process that has already exited. */
function deadPid(): number {
  return spawnSync(process.execPath, ["-e", ""]).pid;
}

test("runs are listed newest first; other folders and folders without status.json are not runs", async () => {
  const dir = await newRunsDir();
  await makeRun(dir, "20261024-120000-a.example-0001", { createdAt: "2026-10-24T10:00:00.000Z" });
  await makeRun(dir, "20261026-120000-a.example-0003", { createdAt: "2026-10-26T10:00:00.000Z" });
  await makeRun(dir, "20261025-120000-b.example-0002", { createdAt: "2026-10-25T10:00:00.000Z" });
  await makeRun(dir, "not-a-job");
  await mkdir(join(dir, "20261027-120000-a.example-0004"));
  assert.deepEqual(
    (await listRuns(dir)).map((run) => run.id.slice(-4)),
    ["0003", "0002", "0001"],
  );
});

test("a missing runs folder is an empty list", async () => {
  assert.deepEqual(await listRuns(join(root, "missing")), []);
});

test("a run in progress is running while its worker lives and crashed when it is gone", async () => {
  const running = { status: "running", finishedAt: null } as const;
  assert.equal((await single({ ...running, pid: process.pid })).status, "running");
  assert.equal((await single({ ...running, pid: deadPid() })).status, "crashed");
});

test("a broken status.json gives an unreadable run with site and date from the id, and hides nothing else", async () => {
  const dir = await newRunsDir();
  await makeRun(dir, "20261024-120000-ok.example-0001");
  const broken = ["{ \"id\": ", "", "{}", "5", "[]", "null", '{"status":"<b>new</b>"}'];
  for (const [index, content] of broken.entries()) {
    await makeBrokenRun(dir, `20261025-12000${index}-careers-page.com-0002`, content);
  }
  const runs = await listRuns(dir);
  assert.equal(runs.length, broken.length + 1);
  for (const run of runs.slice(0, broken.length)) {
    assert.equal(run.status, "unreadable");
    assert.equal(run.site, "careers-page.com");
    assert.equal(run.hasRule, true);
    assert.equal(run.recordedHasRule, null);
    assert.equal(run.link, null);
    assert.match(run.error ?? "", /status\.json cannot be read/);
  }
  assert.equal(runs[0]?.createdAt, new Date(2026, 9, 25, 12, 0, broken.length - 1).toISOString());
});

test("wrong types in status.json do not break the list", async () => {
  const run = await single({
    url: 7,
    createdAt: 5,
    finishedAt: "soon",
    httpStatus: "200",
    error: { a: 1 },
    extraction: "x",
  } as unknown as Partial<JobStatus>);
  assert.equal(run.status, "succeeded");
  assert.equal(run.url, null);
  assert.equal(run.site, "no-rule.example");
  assert.equal(run.createdAt, new Date(2026, 9, 24, 12).toISOString());
  assert.deepEqual([run.finishedAt, run.httpStatus, run.error, run.extraction], [null, null, null, null]);
});

test("only http and https URLs become links", async () => {
  const unsafe = await single({ url: "javascript:alert(1)" });
  assert.equal(unsafe.url, "javascript:alert(1)");
  assert.equal(unsafe.link, null);
  assert.equal((await single({ url: "https://a.example/x" })).link, "https://a.example/x");
});

test("terminal colour codes are removed from errors", async () => {
  assert.equal((await single({ status: "failed", error: "goto\u001b[2m failed\u001b[22m\n" })).error, "goto failed");
});

test("has_rule of a finished extraction is used; before that the current rules decide", async () => {
  const url = "https://www.careers-page.com/x/job/1";
  const recorded = await single({
    url,
    extraction: extraction({ status: "succeeded", site: "careers-page.com", method: "llm", has_rule: false }),
  });
  assert.equal(recorded.hasRule, false);
  assert.equal(recorded.recordedHasRule, false);
  assert.equal(recorded.siteHasRule, true);
  // `running` holds has_rule: false only as a placeholder.
  const running = await single({ url, extraction: extraction({ status: "running", pid: process.pid }) });
  assert.equal(running.hasRule, true);
  assert.equal(running.recordedHasRule, null);
  assert.equal((await single({ url })).hasRule, true);
});

test("only an extraction that looked the rule up records has_rule: false", async () => {
  const recorded = async (change: Partial<JobStatus>) => (await single(change)).recordedHasRule;
  const noRule = extraction({ status: "no_rule", has_rule: false });
  assert.equal(await recorded({ extraction: noRule }), false);
  assert.equal(await recorded({ extraction: extraction({ status: "failed", method: "llm", has_rule: false }) }), false);
  assert.equal(await recorded({ extraction: extraction({ status: "succeeded", method: "rule", has_rule: true }) }), true);
  // An old run without the field.
  const old = { ...noRule, has_rule: undefined } as unknown as typeof noRule;
  assert.equal(await recorded({ extraction: old }), null);
  // Not looked up: failed fetch, queued, running, extraction in progress or stopped before the lookup.
  const failed = await single({ status: "failed" });
  assert.deepEqual([failed.hasRule, failed.recordedHasRule], [false, null]);
  assert.equal(await recorded({ status: "queued", createdAt: new Date().toISOString() }), null);
  assert.equal(await recorded({ status: "running", pid: process.pid }), null);
  assert.equal(await recorded({ extraction: extraction({ status: "running", pid: process.pid }) }), null);
  assert.equal(await recorded({ extraction: extraction({ status: "failed" }) }), null);
});

test("mapInBatches keeps the order and the limit", async () => {
  let active = 0;
  let most = 0;
  const items = Array.from({ length: 10 }, (_, index) => index);
  const results = await mapInBatches(items, 4, async (item) => {
    most = Math.max(most, ++active);
    await new Promise((resolve) => setTimeout(resolve, 10 - item));
    active--;
    return item * 2;
  });
  assert.deepEqual(results, items.map((item) => item * 2));
  assert.equal(most, 4);
});
