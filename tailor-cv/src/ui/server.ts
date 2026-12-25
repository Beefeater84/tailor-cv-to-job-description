// The groups page: `npm run ui`. A local server for `data/`: it shows the groups, changes what the user changes there,
// and opens Claude Code for the steps that need a model.
import { lstat, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ContractError } from "../contract/index.ts";
import { groupDir } from "../storage/files.ts";
import { StorageError, addToGroup, createGroup, removeFromGroup, renameGroup } from "../storage/index.ts";
import { HttpError, UI_ADDRESS, checkChange, ownOrigin, readBody, send, sendJson } from "./http.ts";
import { openTerminal, prepareLaunch, vacancyUrls } from "./launch.ts";
import type { Launch } from "./launch.ts";
import { groupEntries, groupView, vacancyEntries } from "./view.ts";

export const DEFAULT_PORT = 4781;

export interface UiOptions {
  root: string;
  /** Opens the terminal; false when the user has to run the command. Tests give their own. */
  open?: (root: string, launch: Launch) => Promise<boolean>;
}

const ASSETS: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/assets/style.css": ["style.css", "text/css; charset=utf-8"],
  "/assets/page.js": ["page.js", "text/javascript; charset=utf-8"],
  "/assets/dom.js": ["dom.js", "text/javascript; charset=utf-8"],
};

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || value.length > 200) throw new HttpError(400, `"${name}" must be a text of at most 200 characters`);
  return value;
};
const ids = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.length === 0 || !value.every((id) => typeof id === "string")) throw new HttpError(400, `"ids" must be a list of vacancy ids`);
  return value;
};

async function sendPdf(response: ServerResponse, root: string, groupId: string): Promise<void> {
  const path = join(groupDir(root, groupId), "CV.pdf");
  const file = await lstat(path).catch(() => null);
  if (!file?.isFile()) throw new HttpError(404, "The group has no PDF");
  // Shown in a frame of the page; the viewer of the browser needs a policy without `default-src 'none'`.
  send(response, 200, "application/pdf", await readFile(path), { "Content-Security-Policy": "frame-ancestors 'self'", "Content-Disposition": `inline; filename="CV-${groupId}.pdf"` });
}

async function change(root: string, open: NonNullable<UiOptions["open"]>, action: string, groupId: string, body: Record<string, unknown>): Promise<unknown> {
  if (action === "create") return { id: createGroup(root, text(body.name, "name")).id };
  if (action === "rename") renameGroup(root, groupId, text(body.name, "name"));
  else if (action === "add") addToGroup(root, groupId, ids(body.ids));
  else if (action === "remove") removeFromGroup(root, groupId, ids(body.ids));
  else {
    const launch = prepareLaunch(root, groupId, vacancyUrls(body.urls));
    return { opened: await open(root, launch), command: launch.command };
  }
  return {};
}

async function handle({ root, open = openTerminal }: UiOptions, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const origin = ownOrigin(request.headers.host, request.socket.localPort ?? 0);
  if (!origin) throw new HttpError(403, "Unknown Host header");
  const path = (request.url ?? "/").replace(/[?#].*$/s, "");
  const known = /^\/api\/groups(?:\/([a-z0-9-]+)(?:\/(rename|add|remove|run))?)?$/.exec(path);
  const [, groupId = "", action] = known ?? [];
  if (request.method === "POST") {
    if (!known || Boolean(groupId) !== Boolean(action)) throw new HttpError(404, "Not found");
    checkChange(request, origin);
    return sendJson(response, 200, await change(root, open, action ?? "create", groupId, await readBody(request)));
  }
  if (request.method !== "GET" && request.method !== "HEAD") throw new HttpError(405, "Method not allowed");
  const asset = Object.hasOwn(ASSETS, path) ? ASSETS[path] : undefined;
  if (asset) return send(response, 200, asset[1], await readFile(fileURLToPath(new URL(`./public/${asset[0]}`, import.meta.url))));
  if (path === "/api/vacancies") return sendJson(response, 200, vacancyEntries(root));
  if (known && !action) return sendJson(response, 200, groupId ? groupView(root, groupId) : { root, groups: groupEntries(root) });
  const pdf = /^\/groups\/([a-z0-9-]+)\/CV\.pdf$/.exec(path)?.[1];
  if (pdf) return sendPdf(response, root, pdf);
  throw new HttpError(404, "Not found");
}

const CODES: Record<StorageError["code"], number> = { invalid_id: 400, invalid_name: 400, not_found: 404, not_ready: 409, locked: 409 };

export function createUiServer(options: UiOptions): Server {
  return createServer((request, response) => {
    handle(options, request, response).catch((error: unknown) => {
      if (response.headersSent) return void response.destroy();
      if (error instanceof HttpError) return sendJson(response, error.code, { error: error.message });
      if (error instanceof StorageError) return sendJson(response, CODES[error.code], { error: error.message });
      if (error instanceof ContractError) return sendJson(response, 409, { error: error.message });
      console.error(error);
      sendJson(response, 500, { error: "Internal error, see the window of the server" });
    });
  });
}

/** Starts the server on 127.0.0.1; port 0 takes any free one. */
export async function startUiServer(options: UiOptions, port: number): Promise<{ server: Server; url: string }> {
  const server = createUiServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => reject(["EADDRINUSE", "EACCES"].includes(error.code ?? "") ? new Error(`Port ${port} is not free. Choose another one: npm run ui -- --port <port>`) : error));
    server.listen(port, UI_ADDRESS, resolve);
  });
  return { server, url: `http://${UI_ADDRESS}:${(server.address() as AddressInfo).port}/` };
}
