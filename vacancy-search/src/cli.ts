// The command line of the search, e.g. `npm run search:run -- <group-id>`.
import { main } from "./commands/index.ts";
import { apifyToken, loadEnv } from "./env.ts";
import { createApifySource, createBoardSources } from "./sources/index.ts";

const stop = new AbortController();
// SIGBREAK is Ctrl+Break of Windows, SIGHUP a closed window.
for (const name of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"] as const) {
  process.on(name, () => {
    // The second time the user does not want to wait. The runs are shown as interrupted after half a minute.
    if (stop.signal.aborted) process.exit(1);
    console.error("Stopping. What was found is kept; press again to stop at once.");
    stop.abort(new Error("Stopped by the user"));
  });
}

process.exitCode = await main(process.argv.slice(2), {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  signal: stop.signal,
  sources(dataRoot) {
    loadEnv();
    return [createApifySource({ token: apifyToken() }), ...createBoardSources({ dataRoot })];
  },
});
