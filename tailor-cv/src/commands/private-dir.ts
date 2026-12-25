// Where a command may write personal data.
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { UsageError } from "./command.ts";
import { DATA_DIR } from "./profile-files.ts";

const isIn = (path: string, parent: string): boolean => {
  const way = relative(parent, path);
  return !way.startsWith("..") && !isAbsolute(way);
};

/** An absolute directory that git does not see: in `data/`, or outside the repository. */
export function privateDir(option: string, path: string): string {
  if (!isAbsolute(path)) throw new UsageError(`${option} needs an absolute path, not "${path}"`);
  const dir = resolve(path);
  if (isIn(dir, dirname(resolve(DATA_DIR))) && !isIn(dir, resolve(DATA_DIR))) {
    throw new UsageError(`${option} would put personal data where git sees it: use a folder in ${resolve(DATA_DIR)}`);
  }
  return dir;
}
