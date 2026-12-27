// The way the commands of the steps read their arguments, open the data and tell what went wrong.
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { plain } from "../../../vacancy-search/src/commands/index.ts";
import { openStore } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { dataRoot } from "../options.ts";

export interface Output {
  out(line: string): void;
  err(line: string): void;
}

/** Wrong arguments: printed with the usage, and the exit code is 2. */
export class UsageError extends Error {}

export interface Call {
  root: string;
  store: Store;
  args: string[];
  /** A number given with an option, else its default. */
  number(name: string, fallback: number, most: number): number;
  flags: Set<string>;
  /** Prints a command that goes on, with the data folder of this one. */
  goOn(command: string, args: string): void;
  out(line: string): void;
}

export interface Command {
  usage: string;
  summary: string;
  count: [number, number];
  options: string[];
  flags?: string[];
  run(call: Call): Promise<void> | void;
}

const usageOf = (name: string, { usage }: Command): string => `npm run ${name} -- ${usage} [--data <dir>]`;

/** Returns the exit code: 0 done, 1 an error or a refused result, 2 wrong arguments. */
export async function runCommands(commands: Record<string, Command>, [name = "", ...argv]: string[], { out, err }: Output): Promise<number> {
  const print = (text: string): void => out(plainLine(text));
  const command = Object.hasOwn(commands, name) ? commands[name]! : null;
  if (!command) {
    err(`Usage:\n${Object.entries(commands).map(([known, entry]) => `  ${usageOf(known, entry)}\n      ${entry.summary}`).join("\n")}`);
    return 2;
  }
  try {
    const { values, positionals } = parse(command, argv);
    const root = dataRoot(values.data as string | undefined);
    // Opening the storage would create the folder, also one with a mistake in its name.
    if (!existsSync(root)) throw new Error(`There is no data folder ${root}`);
    const store = openStore(root);
    try {
      await command.run({
        root,
        store,
        args: positionals,
        flags: new Set((command.flags ?? []).filter((flag) => values[flag] === true)),
        number(option, fallback, most) {
          const value = (values[option] as string | undefined) ?? String(fallback);
          if (!/^[1-9]\d{0,5}$/.test(value) || Number(value) > most) throw new UsageError(`--${option} needs a number from 1 to ${most}`);
          return Number(value);
        },
        goOn: (next, args) => print(`  npm run ${next} -- ${args}${values.data === undefined ? "" : ` --data "${root}"`}`),
        out: print,
      });
    } finally {
      store.close();
    }
    return 0;
  } catch (error) {
    err((error instanceof Error ? error.message : String(error)).split("\n").map(plainLine).join("\n"));
    if (!(error instanceof UsageError)) return 1;
    err(`Usage: ${usageOf(name, command)}`);
    return 2;
  }
}

/** Titles and answers come from outside, so they cannot control the terminal. The indent stays. */
const plainLine = (text: string): string => /^ */.exec(text)![0] + plain(text);

function parse({ count, options, flags = [] }: Command, argv: string[]): { values: Record<string, unknown>; positionals: string[] } {
  const parsed = (() => {
    try {
      const text = { type: "string" } as const;
      return parseArgs({ args: argv, allowPositionals: true, options: { data: text, ...Object.fromEntries(options.map((option) => [option, text])), ...Object.fromEntries(flags.map((flag) => [flag, { type: "boolean" as const }])) } });
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
  })();
  if (parsed.positionals.length < count[0] || parsed.positionals.length > count[1]) throw new UsageError("Wrong number of arguments");
  return parsed;
}

/** The work folder given to a command. */
export function workFolder(dir: string): string {
  if (!isAbsolute(dir)) throw new UsageError(`Give the absolute path of the work folder, not "${dir}"`);
  return dir;
}

/** What a step costs to read, by a rough count. */
export const tokensOf = (characters: number): string => `${characters} characters to read, about ${Math.ceil(characters / 4)} tokens (characters / 4, an estimate)`;
