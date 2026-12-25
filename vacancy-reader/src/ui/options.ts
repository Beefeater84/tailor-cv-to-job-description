// Options of `npm run ui`: a flag wins over its environment variable, and the variable over the default.
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { RUNS_DIR } from "../fetch/jobs.ts";

export const PORT_VARIABLE = "VACANCY_READER_UI_PORT";
export const RUNS_DIR_VARIABLE = "VACANCY_READER_UI_RUNS_DIR";
export const DEFAULT_PORT = 4780;

/** Port to listen on; 0 means any free port. Throws on a value that is not a port. */
export function uiPort(flag: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const value = (flag ?? env[PORT_VARIABLE]?.trim()) || String(DEFAULT_PORT);
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65_535) throw new Error(`Invalid port: ${value}`);
  return port;
}

/** Absolute path of the runs folder. Throws when a folder given by the user does not exist. */
export async function uiRunsDir(flag: string | undefined, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const value = flag ?? env[RUNS_DIR_VARIABLE]?.trim();
  if (!value) return RUNS_DIR;
  const path = resolve(value);
  const found = await stat(path).catch(() => null);
  if (!found?.isDirectory()) throw new Error(`Runs folder not found: ${path}`);
  return path;
}
