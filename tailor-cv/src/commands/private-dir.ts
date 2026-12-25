// Where a command may write personal data.
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UsageError } from "./command.ts";

const REPOSITORY = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
/** The folder in .gitignore, whatever --data and TAILOR_CV_DATA say. */
const IGNORED = join(REPOSITORY, "data");

const isIn = (path: string, parent: string): boolean => {
  const way = relative(parent, path);
  return !way.startsWith("..") && !isAbsolute(way);
};

/** An absolute directory that git does not see: in `data/`, or outside the repository. */
export function privateDir(option: string, path: string): string {
  if (!isAbsolute(path)) throw new UsageError(`${option} needs an absolute path, not "${path}"`);
  const dir = resolve(path);
  if (isIn(dir, REPOSITORY) && !isIn(dir, IGNORED)) {
    throw new UsageError(`${option} would put personal data where git sees it: use a folder in ${IGNORED}`);
  }
  return dir;
}
