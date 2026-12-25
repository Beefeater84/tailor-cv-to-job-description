// Shared by the commands of `data/` (vacancies, groups, results of the steps): each is a thin layer over `src/storage/`.
// All take `--data <dir>`; the default is `data/` at the root of the repository or the folder in TAILOR_CV_DATA.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { defaultDataRoot } from "../storage/index.ts";
import type { StepStatus } from "../storage/index.ts";
import type { GroupRequirements } from "../contract/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";

interface Call {
  root: string;
  /** The positional arguments; the declared minimum is present. */
  args: string[];
  flags: Set<string>;
}

interface Definition {
  name: string;
  /** Usage without `--data`. */
  usage: string;
  summary: string;
  /** Number of positional arguments: least and most. */
  count: [number, number];
  flags?: string[];
  run(call: Call): void | Promise<void>;
}

/** A command of `data/`: parses `--data`, the flags and the positional arguments. */
export function storageCommand({ name, usage, summary, count, flags = [], run }: Definition): Command {
  return {
    name,
    usage: `${usage} [--data <dir>]`.trim(),
    summary,
    async run(argv) {
      const { values, positionals } = (() => {
        try {
          return parseArgs({
            args: argv,
            allowPositionals: true,
            options: { data: { type: "string" }, ...Object.fromEntries(flags.map((flag) => [flag, { type: "boolean" as const }])) },
          });
        } catch (error) {
          throw new UsageError(error instanceof Error ? error.message : String(error));
        }
      })();
      if (values.data === "") throw new UsageError("--data needs a directory");
      if (positionals.length < count[0] || positionals.length > count[1]) throw new UsageError("Wrong number of arguments");
      const given: Record<string, unknown> = values;
      await run({
        root: resolve(values.data ?? defaultDataRoot()),
        args: positionals,
        flags: new Set(flags.filter((flag) => given[flag] === true)),
      });
      return 0;
    },
  };
}

/** Reads a JSON file given by the user. */
export async function readInput(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try {
    // PowerShell 5.1 writes a byte order mark.
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
}

/** Answers from a file; without a file only `--rest` makes sense. */
export async function readAnswers(path: string | undefined, rest: boolean): Promise<never[]> {
  if (path === undefined && !rest) throw new UsageError("Give a file with answers, --rest, or both");
  // The storage checks the shape.
  return (path === undefined ? [] : await readInput(path)) as never[];
}

export function printStep(name: string, { state, reasons }: StepStatus): void {
  console.log(`${name.padEnd(14)}${state}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}`);
}

export function printRequirements({ requirements, vacancy_count }: GroupRequirements): void {
  for (const { id, text, vacancy_count: count, must_have_count, priority } of requirements) {
    console.log(`${count} of ${vacancy_count}  ${priority.padEnd(12)}  must-have in ${must_have_count}  ${id}  ${text}`);
  }
}
