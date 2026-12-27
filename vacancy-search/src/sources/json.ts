// Reading values out of an answer of a source. The answer is not trusted: a value of another type is no value.

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The object, or an empty one. */
export function objectOf(value: unknown): JsonObject {
  return isObject(value) ? value : {};
}

export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The text, or null when it is missing or blank. */
export function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function textsOf(value: unknown): string[] {
  return listOf(value).flatMap((item) => textOf(item) ?? []);
}

export function numberOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** An id as text, from a text or a whole number. */
export function idOf(value: unknown): string | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? String(value) : textOf(value);
}

/** The day at the start of a time such as "2026-12-20T09:00:00Z". */
export function dayOf(value: unknown): string | null {
  return textOf(value)?.slice(0, 10) ?? null;
}
