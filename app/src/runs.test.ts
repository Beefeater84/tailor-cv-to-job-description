// The runs of the vacancy reader over HTTP, on synthetic runs: pages, live data, plain-text files, and what must be refused.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { RUNS_DIR } from "../../vacancy-reader/src/run-view/index.ts";
import type { RunDetails, RunView } from "../../vacancy-reader/src/run-view/index.ts";
import { makeBrokenRun, makeRun } from "../../vacancy-reader/src/testing/index.ts";
import { ownOrigin } from "./http.ts";
import { DEFAULT_PORT, dataRoot, runsFolder, uiPort } from "./options.ts";
import { findRoute, matchPath } from "./router.ts";
import { startServer } from "./server.ts";
import { raw as rawRequest } from "./testing.ts";

const ID = "20261024-120000-no-rule.example-0001";
const BROKEN_ID = "20261024-120001-no-rule.example-0002";
const HOSTILE_HTML = "<script>alert(1)</script>";

const root = await mkdtemp(join(tmpdir(), "tailor-cv-app-runs-"));
const runsDir = join(root, "runs");
await makeRun(runsDir, ID, {}, { "page.html": HOSTILE_HTML, "vacancy.md": "# Žluťoučký", "empty.txt": "", "x.tmp": "-" });
await makeBrokenRun(runsDir, BROKEN_ID, "{");
await writeFile(join(root, "secret.txt"), "secret");
await writeFile(join(runsDir, "secret.txt"), "secret");

const { server, url } = await startServer({ root, runsDir }, 0);
const port = Number(new URL(url).port);
after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

const raw = (path: string, options?: Parameters<typeof rawRequest>[2]) => rawRequest(url, path, options);

async function runs(): Promise<RunView[]> {
  return ((await (await fetch(`${url}api/runs`)).json()) as { runs: RunView[] }).runs;
}

test("the pages and their assets are served", async () => {
  for (const [path, type] of [
    ["runs", "text/html"],
    [`runs/${ID}`, "text/html"],
    ["assets/style.css", "text/css"],
    ["assets/runs.js", "text/javascript"],
    ["assets/run.js", "text/javascript"],
    ["assets/dom.js", "text/javascript"],
    ["assets/runs-view.js", "text/javascript"],
    ["assets/runs-dom.js", "text/javascript"],
    ["assets/runs.css", "text/css"],
    ["runs?view=flat", "text/html"],
  ]) {
    const response = await fetch(`${url}${path}`);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get("content-type")?.startsWith(type ?? ""), path);
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    await response.body?.cancel();
  }
});

test("the list has the broken run too, and shows a status change on the next request", async () => {
  const states = new Map((await runs()).map((run) => [run.id, run.status]));
  assert.deepEqual([states.get(ID), states.get(BROKEN_ID)], ["succeeded", "unreadable"]);
  const live = "20991024-120000-no-rule.example-0003";
  await makeRun(runsDir, live, { status: "running", pid: process.pid, createdAt: "2099-10-24T10:00:00.000Z" });
  assert.equal((await runs())[0]?.status, "running");
  await makeRun(runsDir, live, { status: "timeout", createdAt: "2099-10-24T10:00:00.000Z" });
  assert.equal((await runs())[0]?.status, "timeout");
  await rm(join(runsDir, live), { recursive: true });
});

test("run details list the regular files without temp files", async () => {
  const details = (await (await fetch(`${url}api/runs/${ID}`)).json()) as RunDetails;
  assert.equal(details.folder, join(runsDir, ID));
  assert.deepEqual(details.files.map((file) => file.name).sort(), ["empty.txt", "page.html", "status.json", "vacancy.md"]);
});

test("files are plain text, page.html too", async () => {
  for (const [name, content] of [
    ["page.html", HOSTILE_HTML],
    ["vacancy.md", "# Žluťoučký"],
    ["empty.txt", ""],
  ]) {
    const response = await fetch(`${url}runs/${ID}/files/${name}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await response.text(), content);
  }
});

for (const path of [
  `/runs/${ID}/files/..%2f..%2fsecret.txt`,
  `/runs/${ID}/files/..%5c..%5csecret.txt`,
  `/runs/${ID}/files/../../../secret.txt`,
  `/runs/${ID}/files/status.json::$DATA`,
  `/runs/${ID}/files/x.tmp`,
  `/runs/${ID}/files/%`,
  `/runs/${ID}/files/%00`,
  `/runs/${ID}/files/`,
  `/runs/..%2f/files/secret.txt`,
  "/runs/../files/secret.txt",
  "/runs/%2e%2e/files/secret.txt",
  "/runs/%2e/files/secret.txt",
  "/api/runs/..",
  "/api/runs/20261024-120000-missing.example-0001",
  "/assets/../server.ts",
  "/assets/..%2fserver.ts",
  "//",
]) {
  test(`refused: ${path}`, async () => {
    const { code, body } = await raw(path);
    assert.equal(code, 404);
    assert.doesNotMatch(body, /secret|createServer/);
  });
}

test("a linked run folder is not followed", async () => {
  const outside = join(root, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.txt"), "secret");
  const id = "20261024-120000-linked.example-0009";
  await symlink(outside, join(runsDir, id), "junction");
  assert.equal((await raw(`/runs/${id}/files/secret.txt`)).code, 404);
  assert.ok(!(await runs()).some((run) => run.id === id));
});

test("another Host is refused (DNS rebinding), also for files", async () => {
  for (const host of ["evil.example", `evil.example:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`]) {
    assert.equal((await raw("/api/runs", { host })).code, 403, host);
    assert.equal((await raw(`/runs/${ID}/files/page.html`, { host })).code, 403, host);
  }
  assert.equal((await raw("/api/runs", { host: `localhost:${port}` })).code, 200);
  assert.equal(ownOrigin(undefined, port), null);
  assert.equal(ownOrigin("127.0.0.1", 80), "http://127.0.0.1");
});

test("runs are read-only", async () => {
  for (const path of ["/api/runs", `/api/runs/${ID}`, `/runs/${ID}/files/page.html`]) {
    for (const method of ["POST", "PUT", "DELETE"]) {
      const { code, allow } = await raw(path, { method });
      assert.deepEqual([code, allow], [405, "GET, HEAD"]);
    }
  }
});

test("a taken port gives a clear error", async () => {
  await assert.rejects(startServer({ root, runsDir }, port), new RegExp(`Port ${port} is already in use.*--port`));
});

test("options: flag, then environment, then default", async () => {
  assert.equal(uiPort(undefined, {}), DEFAULT_PORT);
  assert.equal(uiPort(undefined, { TAILOR_CV_UI_PORT: "5000" }), 5000);
  assert.equal(uiPort("6000", { TAILOR_CV_UI_PORT: "5000" }), 6000);
  for (const value of ["x", "-1", "1.5", "65536"]) assert.throws(() => uiPort(value, {}), /Invalid port/);
  assert.equal(await runsFolder(undefined, {}), RUNS_DIR);
  assert.equal(await runsFolder(undefined, { VACANCY_READER_UI_RUNS_DIR: runsDir }), runsDir);
  await assert.rejects(runsFolder(join(root, "missing"), {}), /Runs folder not found/);
});

test("the data folder is absolute", () => {
  assert.equal(dataRoot(root), root);
  assert.throws(() => dataRoot(""), /--data needs a folder/);
});

test("matchPath decodes parameters and needs the same number of segments", () => {
  assert.deepEqual(matchPath("/runs/:id", "/runs/a%2Fb"), { id: "a/b" });
  assert.equal(matchPath("/runs/:id", "/runs/a/b"), null);
  assert.equal(matchPath("/runs/:id", "/runs/"), null);
});

test("a path without the method names the ones it has", () => {
  const route = (method: "GET" | "POST", path: string) => ({ method, path, handle: () => {} });
  const routes = [route("GET", "/a/:id"), route("POST", "/a/:id"), route("POST", "/b")];
  assert.equal(findRoute(routes, "HEAD", "/a/1").route, routes[0]);
  assert.equal(findRoute(routes, "POST", "/a/1").route, routes[1]);
  assert.deepEqual(findRoute(routes, "PUT", "/a/1"), { route: null, allowed: ["GET", "HEAD", "POST"] });
  assert.deepEqual(findRoute(routes, "GET", "/b"), { route: null, allowed: ["POST"] });
  assert.deepEqual(findRoute(routes, "GET", "/c"), { route: null, allowed: [] });
});
