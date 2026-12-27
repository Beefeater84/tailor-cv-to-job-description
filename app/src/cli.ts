// The pages of the project in the browser: `npm run ui`. It runs until Ctrl+C.
import { parseArgs } from "node:util";
import { missingInstallations } from "./modules.ts";

const USAGE = `Usage: npm run ui -- [--port <port>] [--data <dir>] [--runs <dir>]
  --port  the port on 127.0.0.1; 4781 or TAILOR_CV_UI_PORT by default, 0 for any free one
  --data  the data folder; data/ of the repository or TAILOR_CV_DATA by default
  --runs  the runs of the vacancy reader; its folder runs/ or VACANCY_READER_UI_RUNS_DIR by default`;

function readFlags(): { port?: string; data?: string; runs?: string; help?: boolean } | null {
  try {
    const text = { type: "string" } as const;
    return parseArgs({ options: { port: text, data: text, runs: text, help: { type: "boolean", short: "h" } } }).values;
  } catch (error) {
    console.error(`${(error as Error).message}\n${USAGE}`);
    return null;
  }
}

async function main(): Promise<number> {
  const flags = readFlags();
  if (!flags) return 2;
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const missing = missingInstallations();
  if (missing.length > 0) {
    console.error(`The app uses other modules of this repository, and these are not installed or not up to date: ${missing.join(", ")}.\nRun "npm ci" in each of these folders, then start again.`);
    return 1;
  }
  // Only now: these files import the other modules, which fail to load without their packages.
  const { dataRoot, runsFolder, uiPort } = await import("./options.ts");
  const { startServer } = await import("./server.ts");
  const root = dataRoot(flags.data);
  const runsDir = await runsFolder(flags.runs);
  const { url } = await startServer({ root, runsDir }, uiPort(flags.port));
  console.log(`Open in the browser: ${url}\nData: ${root}\nRuns of the vacancy reader: ${runsDir}\nStop it with Ctrl+C`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
