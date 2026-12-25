// `cv:read`: reads an index CV into profile.json and coverage.json.
import { access, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serializeProfile } from "../contract/index.ts";
import { loadText, readIndexCv } from "../cv-reader/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";

/** `data/profile/` at the root of the repository; `/data/` is in .gitignore. */
const DEFAULT_OUT = fileURLToPath(new URL("../../../data/profile/", import.meta.url));

function parse(args: string[]): { location: string; out: string; force: boolean } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: { out: { type: "string" }, force: { type: "boolean", default: false } },
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const [location, ...rest] = positionals;
  if (!location || rest.length > 0) throw new UsageError("Give one URL or path of an llms-full.txt file");
  if (values.out === "") throw new UsageError("--out needs a directory");
  return { location, out: resolve(values.out ?? DEFAULT_OUT), force: values.force };
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export const cvRead: Command = {
  name: "cv:read",
  usage: "<url-or-path> [--out <dir>] [--force]",
  summary: "read an index CV (llms-full.txt) into profile.json and coverage.json",
  async run(args) {
    const { location, out, force } = parse(args);
    const profilePath = join(out, "profile.json");
    const coveragePath = join(out, "coverage.json");
    if (!force && (await exists(profilePath))) {
      console.error(
        `${profilePath} exists and may hold the candidate's own answers. Use --force to replace it, or --out for another directory.`,
      );
      return 1;
    }

    const { profile, coverage } = readIndexCv(await loadText(location), {
      location,
      readAt: new Date().toISOString(),
    });
    await mkdir(out, { recursive: true });
    // "wx" fails when the file has appeared since the check above.
    await writeFile(profilePath, serializeProfile(profile), { flag: force ? "w" : "wx" });
    await writeFile(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`);

    for (const { block, status, units, name } of coverage.blocks) {
      console.log(`${block}  ${status.padEnd(7)}  ${units === null ? "" : String(units)}`.padEnd(24) + name);
    }
    console.log(`unmapped texts: ${coverage.unmapped.length}, warnings: ${coverage.warnings.length}`);
    for (const warning of coverage.warnings) console.error(`warning: ${warning}`);
    console.log(profilePath);
    console.log(coveragePath);
    return 0;
  },
};
