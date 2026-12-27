// The shape of a command. All take `--data <dir>`; the default is `data/` at the root of the repository or the folder in
// TAILOR_CV_DATA. A new command is a file in this folder and a line in `index.ts`.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { VacancySource } from "../collect/index.ts";
import type { SearchContext } from "../run/index.ts";
import { defaultDataRoot, openStore } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";

/** Wrong arguments: the message is printed with the usage of the command, and the exit code is 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

/** What a command needs from outside; tests give their own. */
export interface Host {
  /** A line of the result. */
  out(line: string): void;
  /** A line about an error. */
  err(line: string): void;
  sources(root: string): VacancySource[];
  /** Aborts at Ctrl+C. */
  signal: AbortSignal;
}

export interface Call {
  root: string;
  store: Store;
  /** The positional arguments; the declared minimum is present. */
  args: string[];
  flags: Set<string>;
  /** The values of the declared `options`, each given any number of times. */
  options: Record<string, string[]>;
  host: Host;
}

export interface Command {
  name: string;
  /** Usage without `--data`. */
  usage: string;
  summary: string;
  /** Number of positional arguments: least and most. */
  count: [number, number];
  flags?: string[];
  /** Options with a value, for example "source" for `--source <name>`. */
  options?: string[];
  /** Returns the exit code. */
  run(call: Call): number | Promise<number>;
}

/** Parses the arguments, opens the storage and runs the command. */
export async function runCommand({ count, flags = [], options = [], run }: Command, argv: string[], host: Host): Promise<number> {
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
          data: { type: "string" },
          ...Object.fromEntries(flags.map((flag) => [flag, { type: "boolean" as const }])),
          ...Object.fromEntries(options.map((option) => [option, { type: "string" as const, multiple: true }])),
        },
      });
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
  })();
  if (values.data === "") throw new UsageError("--data needs a directory");
  if (positionals.length < count[0] || positionals.length > count[1]) throw new UsageError("Wrong number of arguments");
  const root = resolve(values.data ?? defaultDataRoot());
  // Opening the storage would create the folder, also one with a mistake in its name.
  if (!existsSync(root)) throw new Error(`There is no data folder ${root}`);
  const given: Record<string, unknown> = values;
  const call = {
    root,
    args: positionals,
    flags: new Set(flags.filter((flag) => given[flag] === true)),
    options: Object.fromEntries(options.map((option) => [option, (given[option] as string[] | undefined) ?? []])),
    host,
  };
  const store = openStore(root);
  try {
    return await run({ ...call, store });
  } finally {
    store.close();
  }
}

/** The sources named with `--source`, or null for all. A name nobody has is a mistake in the arguments. */
export function chosenSources(sources: VacancySource[], names: string[]): string[] | null {
  const known = sources.map(({ name }) => name);
  const unknown = names.find((name) => !known.includes(name));
  if (unknown !== undefined) throw new UsageError(`There is no source "${unknown}"; there are ${known.join(", ")}`);
  return names.length > 0 ? names : null;
}

export function contextOf({ root, store, host }: Call, onChange?: SearchContext["onChange"]): SearchContext {
  return { root, store, sources: host.sources(root), signal: host.signal, ...(onChange && { onChange }) };
}
