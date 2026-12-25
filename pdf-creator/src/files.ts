// Writes the results so that a reader sees an old file or a new one, never a part of one.
import { randomBytes } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import { PdfCreatorError } from "./errors.ts";

/** On Windows a file another program has open (a PDF viewer, an antivirus) cannot be replaced for that time. */
async function replace(temporary: string, path: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(temporary, path);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      if (attempt === 5) throw new PdfCreatorError(`Another program uses ${path}. Close it and try again.`);
      await setTimeout(20 * 2 ** attempt);
    }
  }
}

/** All files are first written beside their places and then renamed, in the given order. */
export async function writeFiles(files: { path: string; data: Uint8Array | string }[]): Promise<void> {
  const parts = files.map((file) => ({ ...file, temporary: `${file.path}.${randomBytes(4).toString("hex")}.tmp` }));
  try {
    for (const { path, data, temporary } of parts) {
      await mkdir(dirname(path), { recursive: true });
      const file = await open(temporary, "wx");
      try {
        await file.writeFile(data);
        await file.sync();
      } finally {
        await file.close();
      }
    }
    for (const { temporary, path } of parts) await replace(temporary, path);
  } finally {
    for (const { temporary } of parts) await rm(temporary, { force: true });
  }
}
