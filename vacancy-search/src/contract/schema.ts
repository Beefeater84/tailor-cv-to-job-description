// Compiles a JSON Schema of a contract into a function that lists every violation as "<path>: <message>".
import { Ajv } from "ajv";
import type { ErrorObject, SchemaObject } from "ajv";
import addFormatsModule from "ajv-formats";

// ajv-formats is CommonJS with `exports.default`; under NodeNext its default import is typed as the module.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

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

/** `date-time` that Date.parse can also read: the format alone allows "+02" as an offset and a leap second. */
function addReadableTime(ajv: Ajv): void {
  const { validate } = ajv.formats["date-time"] as { validate: (text: string) => boolean };
  ajv.addFormat("date-time", { validate: (text: string) => validate(text) && !Number.isNaN(Date.parse(text)) });
}

/**
 * Returns the check of a schema: every violation of a value, an empty list when it matches.
 * `referenced` are the schemas of other files that it names in `$ref`.
 */
export function compileSchema(schema: SchemaObject, referenced: SchemaObject[] = []): (value: unknown) => string[] {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true, schemas: referenced });
  addFormats(ajv, ["date", "date-time", "uri"]);
  addReadableTime(ajv);
  const check = ajv.compile(schema);
  return (value) => {
    if (check(value)) return [];
    // The failure of `anyOf` itself is already reported by the errors of its branches.
    return (check.errors ?? []).filter((error) => error.keyword !== "anyOf" && !isNullBranch(error)).map(describe);
  };
}
