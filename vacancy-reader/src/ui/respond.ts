// Responses of the UI server. Every response carries the same security headers.
import type { ServerResponse } from "node:http";

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};

export const TEXT = "text/plain; charset=utf-8";

export function send(response: ServerResponse, code: number, type: string, body: string | Buffer): void {
  response.writeHead(code, { ...SECURITY_HEADERS, "Content-Type": type, "Content-Length": Buffer.byteLength(body) });
  response.end(body);
}

export function sendText(response: ServerResponse, code: number, body: string | Buffer): void {
  send(response, code, TEXT, body);
}

export function sendJson(response: ServerResponse, code: number, value: unknown): void {
  send(response, code, "application/json; charset=utf-8", JSON.stringify(value));
}
