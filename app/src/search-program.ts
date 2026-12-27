// The command line of the vacancy search as a process of its own. It reads its key itself, so this server never has it.
// Only fixed words, ids and numbers go on the command line; the data folder goes through the environment.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPOSITORY } from "./modules.ts";

export interface Ended {
  /** Null when the process was stopped from outside. */
  code: number | null;
  out: string;
  err: string;
}

export interface SearchProgram {
  /** Starts a search. It goes on when this server ends. Resolves when it has ended. */
  start(args: string[]): Promise<Ended>;
  /** Runs a command that is over soon, and ends with this server. */
  ask(args: string[]): Promise<Ended>;
}

const MODULE = join(REPOSITORY, "vacancy-search");
const ANSWER_MS = 60_000;
/** Longer than any search. */
const OLD_MS = 24 * 60 * 60 * 1000;
const SAFE = /^[a-z0-9:._-]+$/i;

function commandLine(args: string[]): string[] {
  if (!args.every((arg) => SAFE.test(arg))) throw new Error("The search has an unsafe argument");
  return ["--import", "tsx", join("src", "cli.ts"), ...args];
}

function removeFile(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // Another program reads it. It is a small file in the private data folder.
  }
}

/** A server that ended before its search has left the files of it. */
function removeOldFiles(folder: string): void {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    const changed = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (Date.now() - changed > OLD_MS) removeFile(path);
  }
}

export function searchProgram(root: string): SearchProgram {
  const env = { ...process.env, TAILOR_CV_DATA: root };
  return {
    start(args) {
      // Files, not pipes: a pipe breaks when this server ends.
      const folder = join(root, "work", "searches");
      mkdirSync(folder, { recursive: true });
      removeOldFiles(folder);
      const [out, err] = ["out", "err"].map((end) => join(folder, `${randomUUID()}.${end}`)) as [string, string];
      const files = [openSync(out, "w"), openSync(err, "w")] as const;
      try {
        // Detached: it has no console, so it gets no Ctrl+C of this server, and Windows opens no window for it.
        const child = spawn(process.execPath, commandLine(args), { cwd: MODULE, env, detached: true, windowsHide: true, stdio: ["ignore", ...files] });
        const ended = new Promise<Ended>((resolve, reject) => {
          child.once("error", reject);
          child.once("exit", (code) => {
            try {
              resolve({ code, out: readFileSync(out, "utf8"), err: readFileSync(err, "utf8") });
            } catch (error) {
              reject(error as Error);
            }
          });
        });
        child.unref();
        return ended.finally(() => [out, err].forEach(removeFile));
      } finally {
        for (const file of files) closeSync(file);
      }
    },
    ask(args) {
      return new Promise((resolve, reject) => {
        execFile(process.execPath, commandLine(args), { cwd: MODULE, env, windowsHide: true, timeout: ANSWER_MS, maxBuffer: 16 * 1024 * 1024 }, (error, out, err) => {
          if (error?.killed) return reject(new Error("The search program gave no answer within a minute"));
          // A code that is no number says that the process did not start.
          if (typeof error?.code === "string") return reject(error);
          resolve({ code: error ? (error.code ?? null) : 0, out, err });
        });
      });
    },
  };
}
