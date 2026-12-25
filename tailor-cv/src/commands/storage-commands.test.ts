// The options of the storage commands.
// Cases:
// - --inputs refuses a result made from other inputs, --usage is stored;
// - group:delete asks for --with-cv when only a history is left;
// - cv:read writes to the data root of --data and TAILOR_CV_DATA.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { matchDraft } from "../contract/index.ts";
import type { GroupMatch } from "../contract/index.ts";
import { archiveCv, readMatch, stepInputs } from "../storage/index.ts";
import { GROUP, emptyRoot, exampleRoot } from "../storage/testing.ts";
import type { Loose } from "../storage/testing.ts";
import { cvRead } from "./cv-read.ts";
import { groupDelete } from "./group-delete.ts";
import { matchSave } from "./match-save.ts";
import { stepInputsCommand } from "./step-inputs.ts";

test("review 13: --inputs and --usage reach the storage", async (t) => {
  const root = exampleRoot(t);
  const log = t.mock.method(console, "log", () => {});
  const file = (name: string, value: unknown): string => {
    writeFileSync(join(root, name), JSON.stringify(value));
    return join(root, name);
  };
  await stepInputsCommand.run(["match", GROUP, "--data", root]);
  assert.deepEqual(JSON.parse(String(log.mock.calls[0]?.arguments[0])), stepInputs(root, "match", GROUP));
  const inputs = file("inputs.json", stepInputs(root, "match", GROUP));
  const draft = file("draft.json", matchDraft(readMatch(root, GROUP) as GroupMatch));
  const usage = { agent: "Claude Code", model: null, input_tokens: 10, output_tokens: 2 };
  const save = [GROUP, draft, "--inputs", inputs, "--data", root];
  await matchSave.run([...save, "--usage", file("usage.json", usage)]);
  assert.deepEqual(readMatch(root, GROUP)?.usage, usage);
  await assert.rejects(matchSave.run([...save, "--usage", file("usage.json", { tokens: 1 })]), { name: "ContractError" });

  const path = join(root, "profile", "profile.json");
  const profile: Loose = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...profile, hobbies: null }));
  await assert.rejects(matchSave.run(save), /changed while the step ran/);
  await assert.rejects(matchSave.run([GROUP, draft, "--inputs", draft, "--data", root]), /not the output of step:inputs/);
});

test("review 15: a group with only a history is not deleted without --with-cv", async (t) => {
  const root = exampleRoot(t);
  t.mock.method(console, "log", () => {});
  archiveCv(root, GROUP);
  await assert.rejects(groupDelete.run([GROUP, "--data", root]), /--with-cv/);
  assert.equal(await groupDelete.run([GROUP, "--with-cv", "--data", root]), 0);
});

test("review 14: cv:read uses the data root", async (t) => {
  const root = emptyRoot(t);
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  const source = fileURLToPath(new URL("../cv-reader/index-cv/fixtures/llms-full.txt", import.meta.url));
  await cvRead.run([source, "--data", join(root, "a")]);
  assert.ok(existsSync(join(root, "a", "profile", "profile.json")));
  const before = process.env.TAILOR_CV_DATA;
  process.env.TAILOR_CV_DATA = join(root, "b");
  t.after(() => {
    if (before === undefined) delete process.env.TAILOR_CV_DATA;
    else process.env.TAILOR_CV_DATA = before;
  });
  await cvRead.run([source]);
  assert.ok(existsSync(join(root, "b", "profile", "profile.json")));
});
