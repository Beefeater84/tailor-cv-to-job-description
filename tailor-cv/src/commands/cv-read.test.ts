// The `cv:read` command: files on disk, the guard over an existing profile, a URL source and wrong arguments.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateProfile } from "../contract/index.ts";
import { UsageError } from "./command.ts";
import { cvRead } from "./cv-read.ts";

const FIXTURE = fileURLToPath(new URL("../cv-reader/index-cv/fixtures/llms-full.txt", import.meta.url));

let root: string;
let out: string;

before(async () => {
  root = await mkdtemp(join(tmpdir(), "cv-read-"));
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
});
beforeEach(async () => {
  out = join(await mkdtemp(join(root, "run-")), "profile");
});
after(async () => {
  mock.restoreAll();
  await rm(root, { recursive: true, force: true });
});

test("writes a valid profile and the coverage report", async () => {
  assert.equal(await cvRead.run([FIXTURE, "--out", out]), 0);
  assert.deepEqual((await readdir(out)).sort(), ["coverage.json", "profile.json"]);
  const profile = validateProfile(JSON.parse(await readFile(join(out, "profile.json"), "utf8")));
  assert.equal(profile.meta.sources?.[0]?.location, FIXTURE);
  const coverage = JSON.parse(await readFile(join(out, "coverage.json"), "utf8")) as { blocks: unknown[] };
  assert.equal(coverage.blocks.length, 11);
});

test("replaces an existing profile only with --force", async () => {
  await cvRead.run([FIXTURE, "--out", out]);
  const path = join(out, "profile.json");
  await writeFile(path, "answers");
  await assert.rejects(cvRead.run([FIXTURE, "--out", out]), /Use --force/);
  assert.equal(await readFile(path, "utf8"), "answers");
  assert.equal(await cvRead.run([FIXTURE, "--out", out, "--force"]), 0);
  validateProfile(JSON.parse(await readFile(path, "utf8")));
});

test("reads a URL and reports an HTTP error", async () => {
  const text = await readFile(FIXTURE);
  const server = createServer((request, response) => {
    response.statusCode = request.url === "/llms-full.txt" ? 200 : 404;
    response.end(text);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await assert.rejects(cvRead.run([`${base}/absent.txt`, "--out", out]), /HTTP 404/);
    await assert.rejects(readdir(out));
    assert.equal(await cvRead.run([`${base}/llms-full.txt`, "--out", out]), 0);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("a source that is not an index CV writes nothing", async () => {
  const path = join(root, "notes.txt");
  await writeFile(path, "just notes");
  await assert.rejects(cvRead.run([path, "--out", out]), /not an index CV/);
  await writeFile(path, Buffer.from([0xff, 0xfe, 0x00]));
  await assert.rejects(cvRead.run([path, "--out", out]), /not a UTF-8 text file/);
  await assert.rejects(readdir(out));
});

test("a report that cannot be written leaves no profile and no temporary files", async () => {
  // A directory in the place of the report makes the write fail.
  await mkdir(join(out, "coverage.json"), { recursive: true });
  await assert.rejects(cvRead.run([FIXTURE, "--out", out]));
  assert.deepEqual(await readdir(out), ["coverage.json"]);
  await writeFile(join(out, "profile.json"), "answers");
  await assert.rejects(cvRead.run([FIXTURE, "--out", out, "--force"]));
  assert.equal(await readFile(join(out, "profile.json"), "utf8"), "answers");
});

test("wrong arguments are a usage error", async () => {
  for (const args of [[], ["a", "b"], ["a", "--unknown"], ["a", "--out", ""]]) {
    await assert.rejects(cvRead.run(args), UsageError);
  }
});
