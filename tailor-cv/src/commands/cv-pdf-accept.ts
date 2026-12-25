// `cv:pdf-accept`: checks what the agent extracted from a PDF CV and writes profile.json and coverage.json.
import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { StepRejectedError } from "../agent-step/index.ts";
import { acceptPdfCv } from "../cv-reader/index.ts";
import type { ReadPdfCv } from "../cv-reader/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { privateDir } from "./private-dir.ts";
import { printCoverage, PROFILE_DIR, writeProfile } from "./profile-files.ts";

function parse(args: string[]): { work: string; out: string; check: boolean; force: boolean } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: {
          out: { type: "string" },
          check: { type: "boolean", default: false },
          force: { type: "boolean", default: false },
        },
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const [work, ...rest] = positionals;
  if (!work || rest.length > 0) throw new UsageError("Give one work folder made by cv:pdf-prepare");
  if (!isAbsolute(work)) throw new UsageError(`Give the absolute path of the work folder, not "${work}"`);
  return { work, out: values.out === undefined ? PROFILE_DIR : privateDir("--out", values.out), check: values.check, force: values.force };
}

export const cvPdfAccept: Command = {
  name: "cv:pdf-accept",
  usage: "<work-dir> [--check] [--out <dir>] [--force]",
  summary: "check the agent's result.json and write profile.json and coverage.json; --check only reports",
  async run(args) {
    const { work, out, check, force } = parse(args);
    let read: ReadPdfCv;
    try {
      read = await acceptPdfCv(work);
    } catch (error) {
      if (!(error instanceof StepRejectedError)) throw error;
      console.error(error.message);
      return 1;
    }
    if (check) {
      printCoverage(read.coverage);
      return 0;
    }
    await writeProfile(out, { ...read, force });
    return 0;
  },
};
