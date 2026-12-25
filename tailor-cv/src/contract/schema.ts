// Compiles a JSON Schema of a contract into a function that lists every violation as "<path>: <message>".
import { Ajv } from "ajv";
import type { ErrorObject, SchemaObject } from "ajv";
import addFormatsModule from "ajv-formats";

// ajv-formats is CommonJS with `exports.default`; under NodeNext its default import is typed as the module.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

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

/**
 * The schema as a consumer applies it (ADR 8): any minor version of the same major one, unknown keys are ignored.
 * The stored schemas are the strict ones of the producer.
 */
export function consumerSchema(schema: SchemaObject): SchemaObject {
  const relax = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(relax);
    if (node === null || typeof node !== "object") return node;
    return Object.fromEntries(
      Object.entries(node)
        .filter(([key, value]) => !(key === "additionalProperties" && value === false))
        .map(([key, value]) => [key, relax(value)]),
    );
  };
  const relaxed = relax(schema) as SchemaObject & { properties: Record<string, { const?: string }> };
  const major = String(relaxed.properties.schema_version?.const).split(".")[0];
  relaxed.properties.schema_version = { type: "string", pattern: `^${major}\\.[0-9]+$` } as { const?: string };
  relaxed.$id = String(schema.$id).replace(".schema.json", ".consumer.schema.json");
  return relaxed;
}

/**
 * Returns the check of a schema: every violation of a value, an empty list when it matches. Each schema is compiled on
 * its own, so two with the same `$id`, or one inside another, do not collide.
 */
export function compileSchema(schema: SchemaObject): (value: unknown) => string[] {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  addFormats(ajv, ["date", "date-time", "email", "uri"]);
  const check = ajv.compile(schema);
  return (value) => {
    if (check(value)) return [];
    return (check.errors ?? []).filter((error) => !SUMMARY_KEYWORDS.has(error.keyword) && !isNullBranch(error)).map(describe);
  };
}
