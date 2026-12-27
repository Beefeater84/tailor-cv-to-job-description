// The command line of the ranking, e.g. `npm run rank:list -- <group-id>`.
import { missingInstallations } from "../modules.ts";

const missing = missingInstallations();
if (missing.length > 0) {
  console.error(`The app uses other modules of this repository, and these are not installed or not up to date: ${missing.join(", ")}.\nRun "npm ci" in each of these folders, then try again.`);
  process.exitCode = 1;
} else {
  // Only now: these files import the other modules, which fail to load without their packages.
  const { main } = await import("./commands.ts");
  process.exitCode = await main(process.argv.slice(2), { out: (line) => console.log(line), err: (line) => console.error(line) });
}
