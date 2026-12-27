// Helpers for tests: the server on a free port with a folder of its own, asked over HTTP like a browser asks.
import { request } from "node:http";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { Launch } from "../../tailor-cv/src/groups/index.ts";
import * as roots from "../../tailor-cv/src/testing/index.ts";
import type { Loose } from "../../tailor-cv/src/testing/index.ts";
import { startServer } from "./server.ts";
import type { ServerOptions } from "./server.ts";

/** The servers of each test. Hooks run in the order they were made, and Windows does not delete an open database. */
const servers = new WeakMap<TestContext, (() => Promise<void>)[]>();

const afterServers = (t: TestContext): { after(run: () => void): void } => ({
  after: (run) =>
    t.after(async () => {
      for (const close of servers.get(t) ?? []) await close();
      run();
    }),
});

/** A data root that is deleted after the test, when its servers are closed. */
export const emptyRoot = (t: TestContext): string => roots.emptyRoot(afterServers(t));
export const exampleRoot = (t: TestContext): string => roots.exampleRoot(afterServers(t));

export interface Page {
  /** With a slash at the end. */
  url: string;
  /** What would have been opened in a terminal. */
  launches: Launch[];
  get(path: string): Promise<Loose>;
  post(path: string, body: unknown, headers?: Record<string, string>): Promise<{ code: number; body: Loose }>;
}

/** `root` comes from one of the functions above. */
export async function openPage(t: TestContext, root: string, options: Partial<ServerOptions> = {}): Promise<Page> {
  const launches: Launch[] = [];
  const { server, url } = await startServer({ root, runsDir: join(root, "no-runs"), open: async (_, launch) => launches.push(launch) > 0, ...options }, 0);
  servers.set(t, [
    ...(servers.get(t) ?? []),
    () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  ]);
  return {
    url,
    launches,
    get: async (path) => (await fetch(url + path)).json(),
    async post(path, body, headers = {}) {
      const response = await fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: url.slice(0, -1), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
      return { code: response.status, body: await response.json() };
    },
  };
}

/** A raw request: unlike fetch, it keeps `..` in the path and allows any Host. */
export function raw(url: string, path: string, options: { host?: string; method?: string } = {}): Promise<{ code: number; allow: string | undefined; body: string }> {
  const { hostname, port, host } = new URL(url);
  return new Promise((resolve, reject) => {
    request({ host: hostname, port, path, method: options.method ?? "GET", headers: { Host: options.host ?? host } }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => (body += chunk));
      response.on("end", () => resolve({ code: response.statusCode ?? 0, allow: response.headers.allow, body }));
    })
      .on("error", reject)
      .end();
  });
}
