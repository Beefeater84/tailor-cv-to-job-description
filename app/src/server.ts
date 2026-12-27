// The local server of the pages. It listens on 127.0.0.1 only, and answers only requests that name it in `Host`; a change
// must come from one of its own pages.
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ContractError } from "../../tailor-cv/src/contract/index.ts";
import { StorageError } from "../../tailor-cv/src/storage/index.ts";
import { ContractError as SearchContractError } from "../../vacancy-search/src/contract/index.ts";
import { StorageError as SearchStorageError, openStore } from "../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../vacancy-search/src/storage/index.ts";
import { groupLifeRoutes } from "./group-life.ts";
import { groupRoutes } from "./groups.ts";
import type { GroupOptions } from "./groups.ts";
import { HttpError, UI_ADDRESS, asset, checkChange, ownOrigin, readBody, sendJson, sendText } from "./http.ts";
import { closeReadings, openReadings, readingTouchedAt } from "./rank/index.ts";
import { Rankings } from "./rankings.ts";
import { Readings } from "./readings.ts";
import type { ReadingNow } from "./readings.ts";
import { findRoute } from "./router.ts";
import type { Route } from "./router.ts";
import { runRoutes } from "./runs.ts";
import { searchProgram } from "./search-program.ts";
import type { SearchProgram } from "./search-program.ts";
import { SearchStarts } from "./search-starts.ts";
import { searchRoutes } from "./search.ts";
import { closeProposals, openProposals, proposalTouchedAt } from "./similar/index.ts";
import { similarRoutes } from "./similar-routes.ts";

export interface ServerOptions extends GroupOptions {
  /** The runs of the vacancy reader. */
  runsDir: string;
  /** Runs the commands of the vacancy search. Tests give their own. */
  program?: SearchProgram;
  /** How many vacancies of a group Claude Code is reading now; by default those of its open batches. */
  readingNow?: ReadingNow;
  /** The same for the vacancies of the group that filters are proposed from. */
  proposalNow?: ReadingNow;
}

const pathOf = (request: IncomingMessage): string => (request.url ?? "/").replace(/[?#].*$/s, "");

async function handle(routes: Route[], request: IncomingMessage, response: ServerResponse): Promise<void> {
  const origin = ownOrigin(request.headers.host, request.socket.localPort ?? 0);
  if (!origin) throw new HttpError(403, "Unknown Host header");
  const path = pathOf(request);
  const { method = "GET" } = request;
  const found = findRoute(routes, method, path);
  if (!found.route) {
    if (found.allowed.length === 0) throw new HttpError(404, "Not found");
    response.setHeader("Allow", found.allowed.join(", "));
    throw new HttpError(405, "Method not allowed");
  }
  const isChange = found.route.method === "POST";
  if (isChange) checkChange(request, origin);
  const query = new URLSearchParams(/\?([^#]*)/.exec(request.url ?? "")?.[1]);
  await found.route.handle(response, { params: found.params, query, body: isChange ? await readBody(request) : {} });
}

const CODES: Record<StorageError["code"], number> = { invalid_id: 400, invalid_name: 400, invalid_url: 400, not_found: 404, not_ready: 409, locked: 409 };

const SEARCH_CODES: Partial<Record<SearchStorageError["code"], number>> = { invalid_id: 400, not_found: 404 };

/** The code and the text of an error for the page. One that nobody planned for goes to the window of the server only. */
function explain(error: unknown): [number, string] {
  if (error instanceof HttpError) return [error.code, error.message];
  if (error instanceof StorageError) return [CODES[error.code], error.message];
  if (error instanceof SearchStorageError) return [SEARCH_CODES[error.code] ?? 409, error.message];
  if (error instanceof ContractError || error instanceof SearchContractError) return [409, error.message];
  console.error(error);
  return [500, "Internal error, see the window of the server"];
}

export function createAppServer(options: ServerOptions): Server {
  const { root, runsDir, program = searchProgram(root) } = options;
  const { readingNow = (at, id) => ({ now: openReadings(at, id).ids.length, touched_at: readingTouchedAt(at, id) }), proposalNow = (at, id) => ({ now: openProposals(at, id).ids.length, touched_at: proposalTouchedAt(at, id) }) } = options;
  // Opened when the first request needs it, and tried again when that failed.
  let opened: Store | null = null;
  const store = (): Store => (opened ??= openStore(root));
  const readings = new Readings(root, readingNow, (at, id) => void closeReadings(store(), at, id));
  const proposals = new Readings(root, proposalNow, (at, id) => void closeProposals(store(), at, id));
  const search = { root, store, program, starts: new SearchStarts(program), rankings: new Rankings(root), readings, proposals };
  const routes = [asset("/assets/style.css", "style.css"), asset("/assets/dom.js", "dom.js"), ...groupRoutes(options, search.readings), ...groupLifeRoutes(search), ...searchRoutes(search), ...similarRoutes(search, options.open), ...runRoutes(runsDir)];
  const server = createServer((request, response) => {
    handle(routes, request, response).catch((error: unknown) => {
      const [code, message] = explain(error);
      if (response.headersSent) response.destroy();
      else if (pathOf(request).startsWith("/api/")) sendJson(response, code, { ...(error instanceof HttpError && error.details), error: message });
      else sendText(response, code, message);
    });
  });
  server.once("close", () => {
    opened?.close();
    search.rankings.close();
  });
  return server;
}

/** Starts the server on 127.0.0.1 and resolves with it and its address once it accepts connections; port 0 takes any free one. */
export async function startServer(options: ServerOptions, port: number): Promise<{ server: Server; url: string }> {
  const server = createAppServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      const reason = error.code === "EADDRINUSE" ? "is already in use" : error.code === "EACCES" ? "is not available (reserved or not permitted)" : null;
      reject(reason ? new Error(`Port ${port} ${reason}. Choose another one: npm run ui -- --port <port>`) : error);
    });
    server.listen(port, UI_ADDRESS, resolve);
  });
  return { server, url: `http://${UI_ADDRESS}:${(server.address() as AddressInfo).port}/` };
}
