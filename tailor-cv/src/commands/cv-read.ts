// `cv:read`: reads an index CV into profile.json and coverage.json.
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadText, readIndexCv } from "../cv-reader/index.ts";
import { defaultDataRoot } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { REPLACE_OPTIONS, guardProfile, writeProfile } from "./profile-files.ts";
import type { Replace } from "./profile-files.ts";

function parse(args: string[]): { location: string; out: string; replace: Replace } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: { data: { type: "string" }, out: { type: "string" }, ...REPLACE_OPTIONS },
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
  return { location, out: resolve(values.out ?? join(values.data ?? defaultDataRoot(), "profile")), replace: { force: values.force, keepAnswers: values["keep-answers"] } };
}

export const cvRead: Command = {
  name: "cv:read",
  usage: "<url-or-path> [--data <dir>] [--out <dir>] [--force | --keep-answers]",
  summary: "read an index CV (llms-full.txt) into profile.json and coverage.json",
  async run(args) {
    const { location, out, replace } = parse(args);
    guardProfile(out, replace);
    const { profile, coverage } = readIndexCv(await loadText(location), {
      location,
      readAt: new Date().toISOString(),
    });
    writeProfile(out, { profile, coverage, ...replace });
    return 0;
  },
};
