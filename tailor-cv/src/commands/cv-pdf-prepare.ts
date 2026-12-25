// `cv:pdf-prepare`: the text of a PDF CV and the task for the connected agent, in a new work folder.
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import { PROMPT_FILE } from "../agent-step/index.ts";
import { preparePdfCv } from "../cv-reader/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { privateDir } from "./private-dir.ts";
import { DATA_DIR } from "./profile-files.ts";

const MAX_BYTES = 20 * 1024 * 1024;

function parse(args: string[]): { file: string; work: string | undefined } {
  const { values, positionals } = (() => {
    try {
      return parseArgs({ args, allowPositionals: true, options: { work: { type: "string" } } });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const [file, ...rest] = positionals;
  if (!file || rest.length > 0) throw new UsageError("Give one path of a PDF file");
  // npm runs the command in tailor-cv/, so a relative path would not mean what the user sees.
  if (!isAbsolute(file)) throw new UsageError(`Give the absolute path of the PDF, not "${file}"`);
  return { file, work: values.work === undefined ? undefined : privateDir("--work", values.work) };
}

export const cvPdfPrepare: Command = {
  name: "cv:pdf-prepare",
  usage: "<file.pdf> [--work <dir>]",
  summary: "extract the text of a PDF CV and write a work folder for the connected agent",
  async run(args) {
    const { file, work } = parse(args);
    const { size } = await stat(file);
    if (size > MAX_BYTES) throw new Error(`${file} is over the limit of ${MAX_BYTES / 1024 / 1024} MB`);

    const preparedAt = new Date().toISOString();
    const dir = work ?? join(DATA_DIR, "work", `pdf-cv-${preparedAt.replace(/\D/g, "")}`);
    const { pages, characters, warnings } = await preparePdfCv(await readFile(file), { location: file, dir, preparedAt });
    console.log(`${pages} pages, ${characters} characters`);
    for (const warning of warnings) console.error(`warning: ${warning}`);
    console.log(`Next: do the task in ${join(dir, PROMPT_FILE)}, then run cv:pdf-accept "${dir}"`);
    return 0;
  },
};
