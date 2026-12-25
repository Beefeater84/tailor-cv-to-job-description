// The `cv:pdf-prepare` and `cv:pdf-accept` commands: files on disk, exit codes and the guard over an existing profile.
import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateProfile } from "../contract/index.ts";
import { UsageError } from "./command.ts";
import { cvPdfAccept } from "./cv-pdf-accept.ts";
import { cvPdfPrepare } from "./cv-pdf-prepare.ts";
import { cvRead } from "./cv-read.ts";

const fixture = (name: string): string => fileURLToPath(new URL(`../cv-reader/pdf-cv/fixtures/${name}`, import.meta.url));

let root: string;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "cv-pdf-"));
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
});
after(async () => {
  mock.restoreAll();
  await rm(root, { recursive: true, force: true });
});

test("prepare, check and accept; an existing profile needs --force", async () => {
  const work = join(root, "work");
  const out = join(root, "profile");
  assert.equal(await cvPdfPrepare.run([fixture("one-column.pdf"), "--work", work]), 0);
  assert.deepEqual((await readdir(work)).sort(), ["cv.txt", "prompt.md", "schema.json", "step.json"]);
  await assert.rejects(cvPdfPrepare.run([fixture("one-column.pdf"), "--work", work]), /not empty/);

  await writeFile(join(work, "result.json"), "{}");
  assert.equal(await cvPdfAccept.run([work, "--out", out]), 1);
  await copyFile(fixture("one-column.result.json"), join(work, "result.json"));
  assert.equal(await cvPdfAccept.run([work, "--out", out, "--check"]), 0);
  await assert.rejects(readdir(out));

  assert.equal(await cvPdfAccept.run([work, "--out", out]), 0);
  const path = join(out, "profile.json");
  validateProfile(JSON.parse(await readFile(path, "utf8")));
  assert.deepEqual((await readdir(out)).sort(), ["coverage.json", "profile.json"]);

  await writeFile(path, "answers");
  await assert.rejects(cvPdfAccept.run([work, "--out", out]), /Use --force/);
  assert.equal(await readFile(path, "utf8"), "answers");
  assert.equal(await cvPdfAccept.run([work, "--out", out, "--force"]), 0);
  validateProfile(JSON.parse(await readFile(path, "utf8")));
});

test("a PDF that cannot be read leaves no work folder", async () => {
  const work = join(root, "none");
  await assert.rejects(cvPdfPrepare.run([fixture("no-text.pdf"), "--work", work]), /no text layer/);
  await assert.rejects(readdir(work));
});

test("the work folder and the profile are in the folder of --data or TAILOR_CV_DATA, like every file of data/", async () => {
  const pdf = fixture("one-column.pdf");
  const readIn = async (data: string, ...args: string[]): Promise<void> => {
    assert.equal(await cvPdfPrepare.run([pdf, ...args]), 0);
    const [name = ""] = await readdir(join(data, "work"));
    const work = join(data, "work", name);
    await copyFile(fixture("one-column.result.json"), join(work, "result.json"));
    assert.equal(await cvPdfAccept.run([work, ...args]), 0);
    assert.deepEqual((await readdir(join(data, "profile"))).sort(), ["coverage.json", "profile.json"]);
  };
  await readIn(join(root, "given"), "--data", join(root, "given"));
  const before = process.env.TAILOR_CV_DATA;
  process.env.TAILOR_CV_DATA = join(root, "env");
  try {
    await readIn(join(root, "env"));
    // The variable does not move the folder git ignores.
    const repository = fileURLToPath(new URL("../../../", import.meta.url));
    await assert.rejects(cvPdfAccept.run([root, "--out", join(repository, "profile")]), /where git sees it/);
  } finally {
    if (before === undefined) delete process.env.TAILOR_CV_DATA;
    else process.env.TAILOR_CV_DATA = before;
  }
  await assert.rejects(cvPdfPrepare.run([pdf, "--data", ""]), UsageError);
  await assert.rejects(cvPdfAccept.run([root, "--data", ""]), UsageError);
});

test("personal data goes to data/ or out of the repository, by absolute paths", async () => {
  const repository = fileURLToPath(new URL("../../../", import.meta.url));
  const pdf = fixture("one-column.pdf");
  await assert.rejects(cvPdfPrepare.run(["my-cv/cv.pdf"]), /absolute path/);
  await assert.rejects(cvPdfPrepare.run([pdf, "--work", "work"]), /absolute path/);
  await assert.rejects(cvPdfPrepare.run([pdf, "--work", join(repository, "tailor-cv", "work")]), /where git sees it/);
  await assert.rejects(cvPdfAccept.run(["work"]), /absolute path/);
  await assert.rejects(cvPdfAccept.run([root, "--out", "profile"]), /absolute path/);
  await assert.rejects(cvPdfAccept.run([root, "--out", join(repository, "profile")]), /where git sees it/);
  // Allowed: the folder is only not a work folder.
  await assert.rejects(cvPdfAccept.run([root, "--out", join(repository, "data", "other")]), /not a prepared work folder/);
});

test("wrong arguments are a usage error", async () => {
  for (const args of [[], ["a", "b"], ["a", "--unknown"]]) {
    await assert.rejects(cvPdfPrepare.run(args), UsageError);
    await assert.rejects(cvPdfAccept.run(args), UsageError);
  }
  await assert.rejects(cvPdfPrepare.run(["a", "--work", ""]), UsageError);
  await assert.rejects(cvPdfAccept.run(["a", "--out", ""]), UsageError);
  await assert.rejects(cvRead.run(["cv.pdf"]), /cv:pdf-prepare/);
});
