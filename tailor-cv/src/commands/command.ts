// The shape of a CLI command. A new command is a file in this folder and a line in `src/cli.ts`.

/** Wrong arguments: the CLI prints the message with the usage of the command and exits with 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

export interface Command {
  name: string;
  /** Arguments after the name, for example "<url-or-path> [--force]". */
  usage: string;
  summary: string;
  /** Returns the exit code. */
  run(args: string[]): Promise<number>;
}
