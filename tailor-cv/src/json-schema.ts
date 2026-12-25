// Checks values against a JSON Schema (draft-07) and says what is wrong in one line per violation.
import { Ajv } from "ajv";
import type { ErrorObject } from "ajv";
import addFormatsModule from "ajv-formats";

// ajv-formats is CommonJS with `exports.default`; under NodeNext its default import is typed as the module.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

// Composite keywords whose failure is already reported by the errors of their branches.
const SUMMARY_KEYWORDS = new Set(["if", "anyOf"]);

function describe(error: ErrorObject): string {
  const at = error.instancePath || "/";
  if (error.keyword === "additionalProperties") {
    return `${at}: unknown key "${String(error.params.additionalProperty)}"`;
  }
  if (error.keyword === "required") return `${at}: missing key "${String(error.params.missingProperty)}"`;
  if (error.keyword === "const") return `${at}: must be ${JSON.stringify(error.params.allowedValue)}`;
  if (error.keyword === "enum") return `${at}: must be one of ${JSON.stringify(error.params.allowedValues)}`;
  return `${at}: ${error.message ?? error.keyword}`;
}

/** Compiles a schema into a function that lists every violation of a value with its path; an empty list means valid. */
export function compileSchema(schema: object): (value: unknown) => string[] {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv, ["date", "date-time", "email", "uri"]);
  const check = ajv.compile(schema);
  return (value) =>
    check(value) ? [] : (check.errors ?? []).filter((error) => !SUMMARY_KEYWORDS.has(error.keyword)).map(describe);
}
