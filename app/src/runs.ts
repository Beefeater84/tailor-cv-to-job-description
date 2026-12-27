// The runs of the vacancy reader: the list, one run, and its files. Nothing here changes a run.
import { findRunFolder, getRunDetails, listRuns, readRunFile } from "../../vacancy-reader/src/run-view/index.ts";
import { HttpError, asset, sendJson, sendText } from "./http.ts";
import type { Route } from "./router.ts";

export function runRoutes(runsDir: string): Route[] {
  const page = asset("/runs/:id", "run.html");
  return [
    asset("/runs", "runs.html"),
    asset("/assets/runs.css", "runs.css"),
    asset("/assets/runs.js", "runs.js"),
    asset("/assets/run.js", "run.js"),
    asset("/assets/runs-view.js", "runs-view.js"),
    asset("/assets/runs-dom.js", "runs-dom.js"),
    {
      method: "GET",
      path: "/api/runs",
      handle: async (response) => sendJson(response, 200, { runsDir, runs: await listRuns(runsDir) }),
    },
    {
      method: "GET",
      path: "/api/runs/:id",
      async handle(response, { params: { id = "" } }) {
        const details = await getRunDetails(id, runsDir);
        if (!details) throw new HttpError(404, "Run not found");
        sendJson(response, 200, details);
      },
    },
    {
      ...page,
      async handle(response, call) {
        if (!(await findRunFolder(call.params.id ?? "", runsDir))) throw new HttpError(404, "Run not found");
        await page.handle(response, call);
      },
    },
    {
      // Always plain text: page.html is a third-party page and must never be rendered from this origin.
      method: "GET",
      path: "/runs/:id/files/:name",
      async handle(response, { params: { id = "", name = "" } }) {
        const content = await readRunFile(id, name, runsDir);
        if (!content) throw new HttpError(404, "File not found");
        sendText(response, 200, content);
      },
    },
  ];
}
