// Reading `.env`.
// Cases:
// - the file fills only what the environment does not set, also when it starts with a byte order mark; no file is fine;
// - a blank token is no token.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { APIFY_TOKEN_VARIABLE, apifyToken, loadEnv } from "./env.ts";

test("the file fills what the environment does not set", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "vacancy-search-"));
  const before = process.env[APIFY_TOKEN_VARIABLE];
  t.after(() => {
    rmSync(folder, { recursive: true, force: true });
    if (before === undefined) delete process.env[APIFY_TOKEN_VARIABLE];
    else process.env[APIFY_TOKEN_VARIABLE] = before;
  });
  const file = join(folder, ".env");
  delete process.env[APIFY_TOKEN_VARIABLE];
  loadEnv(file);
  assert.equal(apifyToken(), null);

  writeFileSync(file, `\ufeff${APIFY_TOKEN_VARIABLE}=from-file\n`);
  loadEnv(file);
  assert.equal(apifyToken(), "from-file");

  process.env[APIFY_TOKEN_VARIABLE] = " ";
  loadEnv(file);
  assert.equal(apifyToken(), null);
});
