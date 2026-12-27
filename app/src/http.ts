// The small HTTP parts of the server: who may ask, what may come in, and the headers of every answer. All requests and
// all answers go through this one copy of the security rules.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import type { Route } from "./router.ts";

/** The only address the server listens on. */
export const UI_ADDRESS = "127.0.0.1";

/** An answer that is not a success, with a text for the user. */
export class HttpError extends Error {
  constructor(
    readonly code: number,
    message: string,
    /** More for the page, sent next to the text. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/**
 * The origin of this server when the Host header names it, else null. A site that points its own domain at 127.0.0.1
 * (DNS rebinding) comes with its own name in Host.
 */
export function ownOrigin(host: string | undefined, port: number): string | null {
  // A browser leaves the port 80 out.
  const allowed = [UI_ADDRESS, "localhost"].flatMap((name) => (port === 80 ? [name, `${name}:80`] : [`${name}:${port}`]));
  return host && allowed.includes(host.toLowerCase()) ? `http://${host.toLowerCase()}` : null;
}

/**
 * Refuses a change another site could have sent. A browser always gives `Origin` with a POST, and a form of another
 * site cannot send JSON.
 */
export function checkChange(request: IncomingMessage, origin: string): void {
  if (request.headers.origin?.toLowerCase() !== origin) throw new HttpError(403, "Changes are taken from the pages of this server only");
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) throw new HttpError(415, "Send JSON");
}

const MAX_BODY = 64 * 1024;

/** The JSON object of a request. */
export async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "The request is too long");
    chunks.push(chunk);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value !== null && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // The same answer as for JSON that is no object.
  }
  throw new HttpError(400, "The request is not a JSON object");
}

const HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src data:; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};

export function send(response: ServerResponse, code: number, type: string, body: string | Buffer, headers: Record<string, string> = {}): void {
  response.writeHead(code, { ...HEADERS, "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...headers });
  response.end(body);
}

export function sendJson(response: ServerResponse, code: number, value: unknown): void {
  send(response, code, "application/json; charset=utf-8", JSON.stringify(value));
}

/** Always plain text, never rendered: for files from outside too. */
export function sendText(response: ServerResponse, code: number, body: string | Buffer): void {
  send(response, code, "text/plain; charset=utf-8", body);
}

const TYPES = { html: "text/html", css: "text/css", js: "text/javascript" };

/** A route that serves a file of `public/`. */
export function asset(path: string, name: `${string}.${keyof typeof TYPES}`): Route {
  const type = TYPES[name.slice(name.lastIndexOf(".") + 1) as keyof typeof TYPES];
  const file = fileURLToPath(new URL(`./public/${name}`, import.meta.url));
  return { method: "GET", path, handle: async (response) => send(response, 200, `${type}; charset=utf-8`, await readFile(file)) };
}
