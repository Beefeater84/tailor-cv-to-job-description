// Helpers for tests of the sources: a local server in place of a real API, and a request to a source.
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { CollectRequest, CollectedPosting, SearchRequest, SourcePlan, SourceUpdate, VacancySource } from "../collect/index.ts";
import type { Fetch } from "./http.ts";

interface TestContext {
  after(run: () => void): void;
}

export interface Received {
  method: string;
  /** The URL the source asked for, with the real host. */
  url: URL;
  authorization: string | undefined;
  userAgent: string | undefined;
  body: unknown;
}

/** An answer: JSON with the status 200, or what `send` writes. */
export type Answer = { json: unknown; status?: number } | { send(response: ServerResponse): void };

async function readBody(request: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  return text ? JSON.parse(text) : null;
}

/**
 * A server on 127.0.0.1 that answers for every host. The source gets a `fetch` that sends its requests there, so the
 * code of the source keeps its real addresses.
 */
export async function fakeApi(t: TestContext, answer: (request: Received) => Answer): Promise<{ fetch: Fetch; requests: Received[] }> {
  const requests: Received[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      const { authorization, "user-agent": userAgent, "x-test-url": url } = request.headers;
      const received = { method: request.method!, url: new URL(String(url)), authorization, userAgent, body: await readBody(request) };
      requests.push(received);
      const result = answer(received);
      if ("send" in result) return result.send(response);
      response.writeHead(result.status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(result.json));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return {
    requests,
    fetch: (url, init) => fetch(`http://127.0.0.1:${port}/`, { ...init, headers: { ...(init.headers as Record<string, string>), "x-test-url": url } }),
  };
}

export interface Collected {
  pages: { ids: string[]; skipped: number }[];
  postings: CollectedPosting[];
  updates: SourceUpdate[];
  /** What the source threw, or null. */
  error: Error | null;
}

/** Runs a source to its end and keeps all it gave. */
export async function collectAll(source: VacancySource, request: SearchRequest, plan: SourcePlan, change: Partial<CollectRequest> = {}): Promise<Collected> {
  const result: Collected = { pages: [], postings: [], updates: [], error: null };
  const report = (update: SourceUpdate): void => void result.updates.push(update);
  try {
    for await (const { postings, skipped } of source.collect({ ...request, plan, source_run_id: null, signal: new AbortController().signal, report, ...change })) {
      result.pages.push({ ids: postings.map(({ source_id }) => source_id), skipped });
      result.postings.push(...postings);
    }
  } catch (error) {
    result.error = error as Error;
  }
  return result;
}
