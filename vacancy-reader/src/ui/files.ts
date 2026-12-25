// Safe read access to the files of one folder: only regular files that a listing of the folder shows.
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface FileEntry {
  name: string;
  /** Size in bytes. */
  size: number;
  modifiedAt: string;
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

/** Retries a read that fails for a moment on Windows while another process replaces the file. */
export async function retryBusy<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(errorCode(error) ?? "") || attempt >= 5) throw error;
      await new Promise((r) => setTimeout(r, 30));
    }
  }
}

/** Whether the path is a real folder; a symbolic link or a junction is not. */
export async function isRealFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

/** Names of the regular files in a folder, without links, subfolders and the temp files of atomic writes. */
async function fileNames(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && !entry.name.endsWith(".tmp")).map((entry) => entry.name);
}

export async function listFiles(folder: string): Promise<FileEntry[]> {
  const files: FileEntry[] = [];
  for (const name of await fileNames(folder)) {
    try {
      const { size, mtime } = await lstat(join(folder, name));
      files.push({ name, size, modifiedAt: mtime.toISOString() });
    } catch (error) {
      // Removed since the listing, for example by a second extraction.
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }
  return files;
}

/**
 * Content of a file of the folder, or null when the folder has no such file. The name must equal a listed name,
 * so a path (`../x`, an absolute path, a Windows stream like `x::$DATA`) never reaches the file system.
 */
export async function readListedFile(folder: string, name: string): Promise<Buffer | null> {
  if (!(await fileNames(folder)).includes(name)) return null;
  try {
    return await retryBusy(() => readFile(join(folder, name)));
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
}
