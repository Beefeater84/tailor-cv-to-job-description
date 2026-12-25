// Compiles a JSON Schema into a function that lists every violation as "<path>: <message>".
import { Ajv } from "ajv";
import type { ErrorObject, SchemaObject } from "ajv";
import addFormatsModule from "ajv-formats";

// ajv-formats is CommonJS with `exports.default`; under NodeNext its default import is typed as the module.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

function describe({ instancePath, keyword, message, params }: ErrorObject): string {
  const at = instancePath || "/";
  if (keyword === "additionalProperties") return `${at}: unknown key "${String(params.additionalProperty)}"`;
  if (keyword === "required") return `${at}: missing key "${String(params.missingProperty)}"`;
  return `${at}: ${message ?? keyword}`;
}

/** Returns the check of a schema: every violation of a value, an empty list when it matches. */
export function compileSchema(schema: SchemaObject): (value: unknown) => string[] {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv, ["date", "date-time", "email", "uri"]);
  const check = ajv.compile(schema);
  return (value) => (check(value) ? [] : (check.errors ?? []).filter(({ keyword }) => keyword !== "if" && keyword !== "anyOf").map(describe));
}
