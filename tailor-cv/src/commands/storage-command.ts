// Shared by the commands of `data/` (vacancies, groups, results of the steps): each is a thin layer over `src/storage/`.
// All take `--data <dir>`; the default is `data/` at the root of the repository or the folder in TAILOR_CV_DATA.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { defaultDataRoot } from "../storage/index.ts";
import type { SaveOptions, StepStatus } from "../storage/index.ts";
import type { GroupRequirements, Input, Usage } from "../contract/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";

interface Call {
  root: string;
  /** The positional arguments; the declared minimum is present. */
  args: string[];
  flags: Set<string>;
  /** What `--inputs` and `--usage` give to the function that saves the result; only for a command with `step: true`. */
  save: Pick<SaveOptions, "expectedInputs" | "usage">;
}

interface Definition {
  name: string;
  /** Usage without `--data`. */
  usage: string;
  summary: string;
  /** Number of positional arguments: least and most. */
  count: [number, number];
  flags?: string[];
  /** Adds `--inputs <inputs.json>` (from step:inputs) and `--usage <usage.json>`. */
  step?: boolean;
  run(call: Call): void | Promise<void>;
}

/** A command of `data/`: parses `--data`, the flags and the positional arguments. */
export function storageCommand({ name, usage, summary, count, flags = [], step = false, run }: Definition): Command {
  return {
    name,
    usage: `${usage}${step ? " [--inputs <inputs.json>] [--usage <usage.json>]" : ""} [--data <dir>]`.trim(),
    summary,
    async run(argv) {
      const { values, positionals } = (() => {
        try {
          return parseArgs({
            args: argv,
            allowPositionals: true,
            options: {
              data: { type: "string" },
              ...(step ? { inputs: { type: "string" as const }, usage: { type: "string" as const } } : {}),
              ...Object.fromEntries(flags.map((flag) => [flag, { type: "boolean" as const }])),
            },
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
        save: {
          ...(typeof given.inputs === "string" ? { expectedInputs: await readInputs(given.inputs) } : {}),
          ...(typeof given.usage === "string" ? { usage: (await readInput(given.usage)) as Usage } : {}),
        },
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

/** The inputs `step:inputs` printed. The contract checks the usage; the inputs are only compared, so their shape is checked here. */
async function readInputs(path: string): Promise<Input[]> {
  const inputs = await readInput(path);
  const ok =
    Array.isArray(inputs) &&
    inputs.every((entry: unknown) => {
      const { kind, vacancy_id, sha256 } = (entry ?? {}) as Partial<Input>;
      return typeof kind === "string" && typeof sha256 === "string" && (vacancy_id === null || typeof vacancy_id === "string");
    });
  if (!ok) throw new Error(`${path} is not the output of step:inputs`);
  return inputs as Input[];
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
