// Shared by the commands of `data/` (vacancies, groups, results of the steps): each is a thin layer over `src/storage/`.
// All take `--data <dir>`; the default is `data/` at the root of the repository or the folder in TAILOR_CV_DATA.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PROMPT_FILE } from "../agent-step/index.ts";
import { defaultDataRoot, unplacedProblems } from "../storage/index.ts";
import type { SaveOptions, StepStatus } from "../storage/index.ts";
import type { GroupMatch, GroupRequirements, Input, Usage } from "../contract/index.ts";
import { nextStep } from "../writer/index.ts";
import type { ByCode, Prepared } from "../writer/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";

interface Call {
  root: string;
  /** The positional arguments; the declared minimum is present. */
  args: string[];
  flags: Set<string>;
  /** The values of the declared `options`, each given any number of times. */
  options: Record<string, string[]>;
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
  /** Options with a value, for example "also" for `--also <ref>`. */
  options?: string[];
  /** Adds `--inputs <inputs.json>` (from step:inputs) and `--usage <usage.json>`. */
  step?: boolean;
  run(call: Call): void | Promise<void>;
}

/** A command of `data/`: parses `--data`, the flags and the positional arguments. */
export function storageCommand({ name, usage, summary, count, flags = [], options = [], step = false, run }: Definition): Command {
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
              ...Object.fromEntries(options.map((option) => [option, { type: "string" as const, multiple: true }])),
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
        options: Object.fromEntries(options.map((option) => [option, (given[option] as string[] | undefined) ?? []])),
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

/** What the group needs next, with the commands. The last lines of every command about a group. */
export function printNext(root: string, groupId: string): void {
  const { step, why, commands } = nextStep(root, groupId);
  console.log(`next: ${step} (${why})`);
  for (const command of commands) console.log(`  ${command}`);
}

export function printChanges(changes: string[]): void {
  if (changes.length === 0) return;
  console.log("What changed, to tell the candidate:");
  for (const change of changes) console.log(`- ${change}`);
}

/** The work folder for the agent, or what code has done without one. Returns whether the agent has work. */
export function printPrepared(result: Prepared | ByCode): boolean {
  if (result.state === "done") {
    console.log(`No model is needed: ${result.how}`);
    printChanges(result.changes);
    return false;
  }
  const characters = result.characters.reduce((sum, file) => sum + file.characters, 0);
  for (const { file, characters: count } of result.characters) console.log(`${String(count).padStart(8)}  ${file}`);
  console.log(`${String(characters).padStart(8)}  characters to read, about ${Math.ceil(characters / 4)} tokens (characters / 4, an estimate)`);
  console.log(`Next: do the task in ${join(result.dir, PROMPT_FILE)}, then run`);
  console.log(`  npm run step:accept -- "${result.dir}"`);
  return true;
}

/** Problems only a new merge can take in: one that was skipped and is wanted again does not come back by counting. */
export function printUnplacedProblems(root: string, groupId: string): void {
  const left = unplacedProblems(root, groupId);
  if (left.length === 0) return;
  console.log("Problems of the vacancies that are not among those of the group. If one should be, merge again (requirements:prepare --again):");
  for (const { vacancy_id, problem_id, text } of left) console.log(`- ${vacancy_id} ${problem_id}: ${text}`);
}

export function printMatch({ matches }: GroupMatch): void {
  for (const status of ["covered", "partial", "gap"]) {
    console.log(`${status.padEnd(8)}${matches.filter((match) => match.status === status).length}`);
  }
}

export function printStep(name: string, { state, reasons }: StepStatus): void {
  console.log(`${name.padEnd(14)}${state}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}`);
}

export function printRequirements({ requirements, vacancy_count }: GroupRequirements): void {
  for (const { id, text, vacancy_count: count, must_have_count, priority } of requirements) {
    console.log(`${count} of ${vacancy_count}  ${priority.padEnd(12)}  must-have in ${must_have_count}  ${id}  ${text}`);
  }
}

/** Prints where the profile still has a number that a correction replaced. */
export function printOldNumbers(lines: string[]): void {
  if (lines.length === 0) return;
  console.log(`Check these, and correct them with profile:update when they say the same thing:\n${lines.map((line) => `- ${line}`).join("\n")}`);
}
