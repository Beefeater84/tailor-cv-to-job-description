// Minimal routing: patterns with `:name` segments, matched against the raw request path.
import type { ServerResponse } from "node:http";

export type PathParams = Record<string, string>;

export interface Call {
  /** Decoded, so a parameter can hold any character, also `/` and `..`: the handler validates it before use. */
  params: PathParams;
  query: URLSearchParams;
  /** The JSON object of a POST; empty for a GET. */
  body: Record<string, unknown>;
}

export interface Route {
  /** GET routes answer HEAD too. A POST gets here only from a page of this server. */
  method: "GET" | "POST";
  /** Path pattern, e.g. `/runs/:id/files/:name`. A `:name` segment matches exactly one path segment. */
  path: string;
  handle: (response: ServerResponse, call: Call) => Promise<void> | void;
}

/** Matches a path against a pattern and returns its decoded parameters, or null. */
export function matchPath(pattern: string, path: string): PathParams | null {
  const expected = pattern.split("/");
  const actual = path.split("/");
  if (expected.length !== actual.length) return null;
  const params: PathParams = {};
  for (const [index, part] of expected.entries()) {
    const value = actual[index] ?? "";
    if (!part.startsWith(":")) {
      if (part !== value) return null;
      continue;
    }
    if (value === "") return null;
    try {
      params[part.slice(1)] = decodeURIComponent(value);
    } catch {
      return null;
    }
  }
  return params;
}

/** The route for a request; without one, the methods the path has, which are none when nothing is there. */
export function findRoute(routes: readonly Route[], method: string, path: string): { route: Route; params: PathParams } | { route: null; allowed: string[] } {
  const wanted = method === "HEAD" ? "GET" : method;
  const allowed = new Set<string>();
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (!params) continue;
    if (route.method === wanted) return { route, params };
    for (const name of route.method === "GET" ? ["GET", "HEAD"] : ["POST"]) allowed.add(name);
  }
  return { route: null, allowed: [...allowed] };
}
