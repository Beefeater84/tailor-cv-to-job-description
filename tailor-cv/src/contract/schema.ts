// Compiles a JSON Schema of a contract into a function that lists every violation as "<path>: <message>".
import { Ajv } from "ajv";
import type { ErrorObject, SchemaObject } from "ajv";
import addFormatsModule from "ajv-formats";

// ajv-formats is CommonJS with `exports.default`; under NodeNext its default import is typed as the module.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv, ["date", "date-time", "email", "uri"]);

// Composite keywords whose failure is already reported by the errors of their branches.
const SUMMARY_KEYWORDS = new Set(["if", "anyOf"]);

/** "must be null" from the null branch of a nullable object, next to the errors of the object itself. */
function isNullBranch({ keyword, params, schemaPath }: ErrorObject): boolean {
  return keyword === "type" && params.type === "null" && /\/anyOf\/\d+\/type$/.test(schemaPath);
}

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

/** Returns the check of a schema: every violation of a value, an empty list when it matches. */
export function compileSchema(schema: SchemaObject): (value: unknown) => string[] {
  const check = ajv.compile(schema);
  return (value) => {
    if (check(value)) return [];
    return (check.errors ?? []).filter((error) => !SUMMARY_KEYWORDS.has(error.keyword) && !isNullBranch(error)).map(describe);
  };
}
