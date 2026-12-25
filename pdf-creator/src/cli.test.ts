import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { cvWithJobs, exampleCv, toBytes } from "./testing.ts";

const folder = mkdtempSync(join(tmpdir(), "pdf-creator-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const run = (...args: string[]): { status: number | null; stdout: string; stderr: string } =>
  spawnSync(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./cli.ts", import.meta.url)), ...args], {
    encoding: "utf8",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
  });

test("writes the two files, touches no other, and keeps them when the next CV is broken", () => {
  const input = join(folder, "cv.json");
  writeFileSync(input, toBytes(cvWithJobs(8, 5)));
  writeFileSync(join(folder, "report.json"), "other");
  const { status, stderr } = run(input, folder);
  assert.equal(status, 0, stderr);
  assert.match(stderr, /does not fit: \d pages, 1 allowed/);
  assert.deepEqual(readdirSync(folder).sort(), ["CV.pdf", "cv.json", "pdf-report.json", "report.json"]);
  assert.equal(readFileSync(join(folder, "report.json"), "utf8"), "other");
  const hash = (name: string): string => createHash("sha256").update(readFileSync(join(folder, name))).digest("hex");
  const report = JSON.parse(readFileSync(join(folder, "pdf-report.json"), "utf8"));
  assert.equal(report.pdf.sha256, hash("CV.pdf"));
  assert.equal(report.cv.sha256, hash("cv.json"));

  const before = hash("CV.pdf");
  writeFileSync(input, toBytes({ ...exampleCv(), header: null }));
  const broken = run(input, folder);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /\/header/);
  assert.equal(hash("CV.pdf"), before);
  assert.deepEqual(readdirSync(folder).sort(), ["CV.pdf", "cv.json", "pdf-report.json", "report.json"]);
});

test("wrong arguments exit with 2, a missing file with 1", () => {
  assert.equal(run().status, 2);
  assert.equal(run("cv.json", folder, "--max-pages", "0").status, 2);
  assert.equal(run("cv.json", folder, "--unknown").status, 2);
  assert.equal(run(join(folder, "missing.json"), folder).status, 1);
});
