// The options of the storage commands.
// Cases:
// - --inputs refuses a result made from other inputs, --usage is stored;
// - group:delete asks for --with-cv when only a history is left;
// - cv:read writes to the data root of --data and TAILOR_CV_DATA;
// - the writer's commands: a revision from the command line, one accept command for every step, next at the end;
// - profile:update, --check, profile:history, profile:restore.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { matchDraft } from "../contract/index.ts";
import type { GroupMatch } from "../contract/index.ts";
import { archiveCv, readCv, readMatch, readProfile, stepInputs } from "../storage/index.ts";
import { GROUP, emptyRoot, exampleRoot } from "../storage/testing.ts";
import type { Loose } from "../storage/testing.ts";
import { cvPrepare } from "./cv-prepare.ts";
import { cvRead } from "./cv-read.ts";
import { groupDelete } from "./group-delete.ts";
import { groupStatusCommand } from "./group-status.ts";
import { matchSave } from "./match-save.ts";
import { profileHistory } from "./profile-history.ts";
import { profileRestore } from "./profile-restore.ts";
import { profileUpdate } from "./profile-update.ts";
import { stepAccept } from "./step-accept.ts";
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

test("the writer's commands: prepare, accept, next", async (t) => {
  const root = exampleRoot(t);
  const log = t.mock.method(console, "log", () => {});
  const printed = (): string => log.mock.calls.map(({ arguments: [line] }) => String(line)).join("\n");
  const findings = join(root, "findings.json");
  writeFileSync(findings, JSON.stringify([{ rule: "SUM-01", place: "/summary/1/text", quote: null, reason: "Too long." }]));
  await cvPrepare.run([GROUP, "--findings", findings, "--also", "skill-playwright", "--data", root]);
  const [, dir = ""] = /step:accept -- "([^"]+)"/.exec(printed()) ?? [];
  assert.ok(existsSync(join(dir, "prompt.md")), printed());
  assert.match(printed(), /characters to read, about \d+ tokens/);
  await assert.rejects(stepAccept.run([dir, "--data", root]), /no readable result\.json/);
  const agent = { model: null, input_tokens: null, output_tokens: null };
  writeFileSync(join(dir, "result.json"), JSON.stringify({ agent, output: { changes: [{ place: "/summary/1/text", value: "Leads the checkout." }], unchanged: null } }));
  await stepAccept.run([dir, "--data", root]);
  assert.equal(readCv(root, GROUP)?.summary[1]?.text, "Leads the checkout.");
  await groupStatusCommand.run([GROUP, "--data", root]);
  assert.match(printed(), /next: check \(the report is missing/);
  await assert.rejects(cvPrepare.run([GROUP, "--also", "skill-nowhere", "--data", root]), /no unit skill-nowhere/);
});

test("the profile from the command line: check, update, history, restore", async (t) => {
  const root = exampleRoot(t);
  const log = t.mock.method(console, "log", () => {});
  const changes = join(root, "changes.json");
  writeFileSync(changes, JSON.stringify([{ op: "set", unit: "search", fields: { time_zone: "Europe/Madrid" }, origin: "candidate" }]));
  const zone = (): string | null | undefined => readProfile(root)?.search.time_zone;
  const before = zone();
  await profileUpdate.run([changes, "--check", "--data", root]);
  assert.equal(zone(), before);
  await profileUpdate.run([changes, "--data", root]);
  assert.equal(zone(), "Europe/Madrid");
  log.mock.resetCalls();
  await profileHistory.run(["--data", root]);
  const version = /\d{4}-\d\d-\d\dT[\d-]+Z/.exec(log.mock.calls.map(({ arguments: [line] }) => String(line)).join("\n"))?.[0] ?? "";
  await profileRestore.run([version, "--data", root]);
  assert.equal(zone(), before);
});
