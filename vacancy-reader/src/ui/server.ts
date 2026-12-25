// Local, read-only web server of the runs page: `npm run ui`.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { readListedFile } from "./files.ts";
import { isAllowedHost, UI_ADDRESS } from "./host.ts";
import { send, sendJson, sendText } from "./respond.ts";
import { findRoute } from "./router.ts";
import type { Route } from "./router.ts";
import { findRunFolder, getRunDetails, listRuns } from "./runs.ts";

const HTML = "text/html; charset=utf-8";
const SCRIPT = "text/javascript; charset=utf-8";

async function sendAsset(response: ServerResponse, name: string, type: string): Promise<void> {
  send(response, 200, type, await readFile(fileURLToPath(new URL(`./public/${name}`, import.meta.url))));
}

function asset(path: string, name: string, type: string): Route {
  return { path, handle: (response) => sendAsset(response, name, type) };
}

function uiRoutes(runsDir: string): Route[] {
  return [
    asset("/", "index.html", HTML),
    asset("/assets/style.css", "style.css", "text/css; charset=utf-8"),
    asset("/assets/index.js", "index.js", SCRIPT),
    asset("/assets/run.js", "run.js", SCRIPT),
    asset("/assets/dom.js", "dom.js", SCRIPT),
    asset("/assets/view.js", "view.js", SCRIPT),
    {
      path: "/api/runs",
      handle: async (response) => sendJson(response, 200, { runsDir, runs: await listRuns(runsDir) }),
    },
    {
      path: "/api/runs/:id",
      handle: async (response, { id = "" }) => {
        const details = await getRunDetails(id, runsDir);
        if (details) sendJson(response, 200, details);
        else sendJson(response, 404, { error: "Run not found" });
      },
    },
    {
      path: "/runs/:id",
      handle: async (response, { id = "" }) => {
        if (await findRunFolder(id, runsDir)) await sendAsset(response, "run.html", HTML);
        else sendText(response, 404, "Run not found");
      },
    },
    {
      // Always plain text: page.html is a third-party page and must never be rendered from this origin.
      path: "/runs/:id/files/:name",
      handle: async (response, { id = "", name = "" }) => {
        const folder = await findRunFolder(id, runsDir);
        const content = folder && (await readListedFile(folder, name));
        if (content) sendText(response, 200, content);
        else sendText(response, 404, "File not found");
      },
    },
  ];
}

async function handle(routes: Route[], request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!isAllowedHost(request.headers.host, request.socket.localPort ?? 0)) {
    sendText(response, 403, "Forbidden: unknown Host header");
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    sendText(response, 405, "Method not allowed: this server is read-only");
    return;
  }
  const path = (request.url ?? "/").replace(/[?#].*$/s, "");
  const match = findRoute(routes, path);
  if (match) await match.route.handle(response, match.params, request);
  else sendText(response, 404, "Not found");
}

export function createUiServer(runsDir: string): Server {
  const routes = uiRoutes(runsDir);
  return createServer((request, response) => {
    handle(routes, request, response).catch((error: unknown) => {
      console.error(error);
      if (response.headersSent) response.destroy();
      else sendText(response, 500, "Internal error, see the server output");
    });
  });
}

/** Starts the server on 127.0.0.1 and resolves with it and its address once it accepts connections. */
export async function startUiServer(runsDir: string, port: number): Promise<{ server: Server; url: string }> {
  const server = createUiServer(runsDir);
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      const reason =
        error.code === "EADDRINUSE"
          ? "is already in use"
          : error.code === "EACCES"
            ? "is not available (reserved or not permitted)"
            : null;
      reject(reason ? new Error(`Port ${port} ${reason}. Choose another one: npm run ui -- --port <port>`) : error);
    });
    server.listen(port, UI_ADDRESS, resolve);
  });
  return { server, url: `http://${UI_ADDRESS}:${(server.address() as AddressInfo).port}/` };
}
