// Minimal path routing of the UI server: patterns with `:name` segments, matched against the raw request path.
import type { IncomingMessage, ServerResponse } from "node:http";

export type PathParams = Record<string, string>;

export interface Route {
  /** Path pattern, e.g. `/runs/:id/files/:name`. A `:name` segment matches exactly one path segment. */
  path: string;
  handle: (response: ServerResponse, params: PathParams, request: IncomingMessage) => Promise<void> | void;
}

/**
 * Matches a path against a pattern and returns its decoded parameters, or null. A decoded parameter can hold any
 * character, also `/` and `..`: the handler validates it before use.
 */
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

/** The first route that matches the path, with its parameters, or null. */
export function findRoute(routes: readonly Route[], path: string): { route: Route; params: PathParams } | null {
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (params) return { route, params };
  }
  return null;
}
