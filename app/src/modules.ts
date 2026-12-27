// The other modules this app works with. Each has its own packages, and Node looks for them in its folder.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));

const MODULES = ["tailor-cv", "vacancy-reader", "vacancy-search"];

/** The modules without all the packages they need to run. */
export function missingInstallations(repository = REPOSITORY): string[] {
  return MODULES.filter((module) => {
    const { dependencies } = JSON.parse(readFileSync(join(repository, module, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    // tsx runs the commands of a module that is started as a process.
    return ["tsx", ...Object.keys(dependencies)].some((name) => !existsSync(join(repository, module, "node_modules", name, "package.json")));
  });
}
