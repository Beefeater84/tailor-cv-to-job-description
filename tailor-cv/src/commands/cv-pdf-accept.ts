// `cv:pdf-accept`: checks what the agent extracted from a PDF CV and writes profile.json and coverage.json.
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { StepRejectedError } from "../agent-step/index.ts";
import { acceptPdfCv } from "../cv-reader/index.ts";
import type { ReadPdfCv } from "../cv-reader/index.ts";
import { defaultDataRoot } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { privateDir } from "./private-dir.ts";
import { REPLACE_OPTIONS, printCoverage, writeProfile } from "./profile-files.ts";
import type { Replace } from "./profile-files.ts";

function parse(args: string[]): { work: string; out: string; check: boolean; replace: Replace } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: {
          data: { type: "string" },
          out: { type: "string" },
          check: { type: "boolean", default: false },
          ...REPLACE_OPTIONS,
        },
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const [work, ...rest] = positionals;
  if (!work || rest.length > 0) throw new UsageError("Give one work folder made by cv:pdf-prepare");
  if (values.data === "") throw new UsageError("--data needs a directory");
  if (!isAbsolute(work)) throw new UsageError(`Give the absolute path of the work folder, not "${work}"`);
  const out = values.out === undefined ? resolve(values.data ?? defaultDataRoot(), "profile") : privateDir("--out", values.out);
  return { work, out, check: values.check, replace: { force: values.force, keepAnswers: values["keep-answers"] } };
}

export const cvPdfAccept: Command = {
  name: "cv:pdf-accept",
  usage: "<work-dir> [--check] [--data <dir>] [--out <dir>] [--force | --keep-answers]",
  summary: "check the agent's result.json and write profile.json and coverage.json; --check only reports",
  async run(args) {
    const { work, out, check, replace } = parse(args);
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
    writeProfile(out, { ...read, ...replace });
    return 0;
  },
};
