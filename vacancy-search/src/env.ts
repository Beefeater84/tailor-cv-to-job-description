// Environment of the vacancy search: `vacancy-search/.env` fills variables the environment does not set.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

/** The optional local env file of the module; never committed. */
export const ENV_FILE = fileURLToPath(new URL("../.env", import.meta.url));

/** Name of the variable that holds the Apify token. */
export const APIFY_TOKEN_VARIABLE = "APIFY_TOKEN";

/**
 * Loads `vacancy-search/.env` into process.env if the file exists. A variable already set in the environment wins.
 * Call it once at the start of a process; tests never call it without a file of their own.
 */
export function loadEnv(file: string = ENV_FILE): void {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  // Some editors of Windows start a file with a byte order mark, which would become a part of the first name.
  for (const [name, value] of Object.entries(parseEnv(text.replace(/^\ufeff/, "")))) {
    if (process.env[name] === undefined) process.env[name] = value;
  }
}

/** The Apify token from the environment, or null when it is not set or blank. */
export function apifyToken(): string | null {
  return process.env[APIFY_TOKEN_VARIABLE]?.trim() || null;
}
