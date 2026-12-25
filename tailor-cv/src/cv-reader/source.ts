// Loads the text of a source CV from a URL or a local file.
import { readFile } from "node:fs/promises";

const TIMEOUT_MS = 30_000;

export const isUrl = (location: string): boolean => /^https?:\/\//i.test(location);

/** Reads a URL or a local path as UTF-8 text. Throws when it cannot be read or is not UTF-8. */
export async function loadText(location: string): Promise<string> {
  const bytes = isUrl(location) ? await download(location) : await readFile(location);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${location} is not a UTF-8 text file`);
  }
}

async function download(url: string): Promise<ArrayBuffer> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.arrayBuffer();
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
    throw new Error(`Cannot load ${url}: ${error instanceof Error ? error.message : String(error)}${cause}`, {
      cause: error,
    });
  }
}
