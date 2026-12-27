// Requests to the APIs of job sources: JSON answers with a time limit, a size limit and no redirects.
import { setTimeout as sleep } from "node:timers/promises";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface JsonRequest {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
  /** Only tests give another one, to answer in place of the real API. */
  fetch?: Fetch;
}

/** The request got no usable answer. The message has no headers and no URL. */
export class RequestError extends Error {
  override readonly name = "RequestError";

  /** `status` is null when there was no answer; `body` is the start of the answer. */
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly body = "",
  ) {
    super(message);
  }

  /** Whether asking again can help. */
  get isTemporary(): boolean {
    return this.status === null || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

async function readText(response: Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop by an error closes the connection.
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > maxBytes) throw new RequestError(`the answer is larger than ${Math.round(maxBytes / 1e6)} MB`, response.status);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The code of a network error, such as ECONNREFUSED. The message itself could repeat a header. */
function networkCode(error: unknown): string {
  const { code, cause } = error as { code?: unknown; cause?: { code?: unknown } };
  return String(cause?.code ?? code ?? "no connection");
}

/**
 * Asks for JSON. A redirect is an error: it could lead to another host, and a token must not follow it. When `signal`
 * aborts, its reason is thrown; any other failure is a `RequestError`.
 */
export async function requestJson(url: string, request: JsonRequest): Promise<unknown> {
  const { method = "GET", headers = {}, body, timeoutMs, maxBytes, signal, fetch: send = fetch } = request;
  const timeout = AbortSignal.timeout(timeoutMs);
  let status: number;
  let text: string;
  try {
    const response = await send(url, {
      method,
      headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? null : JSON.stringify(body),
      redirect: "manual",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    status = response.status;
    text = await readText(response, maxBytes);
  } catch (error) {
    signal?.throwIfAborted();
    if (timeout.aborted) throw new RequestError(`no answer within ${timeoutMs / 1000} seconds`);
    if (error instanceof RequestError) throw error;
    throw new RequestError(`the request failed (${networkCode(error)})`);
  }
  if (status >= 300 && status < 400) throw new RequestError(`the answer is a redirect (HTTP ${status}), which is not followed`, status);
  if (status < 200 || status >= 300) throw new RequestError(`HTTP ${status}`, status, text.slice(0, 2000));
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError("the answer is not JSON", status);
  }
}

/** Runs a request that can be repeated without harm, again after a temporary failure. The pause doubles each time. */
export async function withRetries<T>(run: () => Promise<T>, { attempts, pauseMs, signal }: { attempts: number; pauseMs: number; signal?: AbortSignal }): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts || !(error instanceof RequestError) || !error.isTemporary) throw error;
      await pause(pauseMs * 2 ** (attempt - 1), signal);
    }
  }
}

/** Waits. When `signal` aborts, its reason is thrown. */
export async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  try {
    await sleep(ms, undefined, { signal });
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  }
}
