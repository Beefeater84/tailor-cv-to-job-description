// `cv:read`: reads an index CV into profile.json and coverage.json.
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadText, readIndexCv } from "../cv-reader/index.ts";
import { defaultDataRoot } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { guardProfile, writeProfile } from "./profile-files.ts";

function parse(args: string[]): { location: string; out: string; force: boolean } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: { data: { type: "string" }, out: { type: "string" }, force: { type: "boolean", default: false } },
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const [location, ...rest] = positionals;
  if (!location || rest.length > 0) throw new UsageError("Give one URL or path of an llms-full.txt file");
  if (/\.pdf$/i.test(location)) throw new UsageError("A PDF is read with cv:pdf-prepare and cv:pdf-accept");
  if (values.data === "") throw new UsageError("--data needs a directory");
  if (values.out === "") throw new UsageError("--out needs a directory");
  return { location, out: resolve(values.out ?? join(values.data ?? defaultDataRoot(), "profile")), force: values.force };
}

export const cvRead: Command = {
  name: "cv:read",
  usage: "<url-or-path> [--data <dir>] [--out <dir>] [--force]",
  summary: "read an index CV (llms-full.txt) into profile.json and coverage.json",
  async run(args) {
    const { location, out, force } = parse(args);
    await guardProfile(out, force);
    const { profile, coverage } = readIndexCv(await loadText(location), {
      location,
      readAt: new Date().toISOString(),
    });
    await writeProfile(out, { profile, coverage, force });
    return 0;
  },
};
