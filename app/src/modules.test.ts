// Which modules lack packages, on invented repositories.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { missingInstallations } from "./modules.ts";

test("a module without its packages, or with only the old ones, is named", (t) => {
  const repository = mkdtempSync(join(tmpdir(), "tailor-cv-app-modules-"));
  t.after(() => rmSync(repository, { recursive: true, force: true }));
  const install = (module: string, ...names: string[]): void => {
    mkdirSync(join(repository, module), { recursive: true });
    writeFileSync(join(repository, module, "package.json"), JSON.stringify({ dependencies: { ajv: "1.0.0" } }));
    for (const name of names) {
      mkdirSync(join(repository, module, "node_modules", name), { recursive: true });
      writeFileSync(join(repository, module, "node_modules", name, "package.json"), "{}");
    }
  };
  install("tailor-cv", "ajv", "tsx");
  install("vacancy-reader");
  install("vacancy-search", "tsx");
  assert.deepEqual(missingInstallations(repository), ["vacancy-reader", "vacancy-search"]);
  assert.deepEqual(missingInstallations(), [], "this repository");
});
