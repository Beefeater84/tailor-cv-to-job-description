// The tailored CV (cv.json): the keys the PDF creator prints, and the check of a file against the schema of the contract.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SchemaObject } from "ajv";
import { PdfCreatorError } from "./errors.ts";
import { compileSchema } from "./schema.ts";

export interface Line {
  text: string;
}

export interface Period {
  start: string;
  end: string;
}

export interface Job {
  type: "job";
  company: string;
  positions: { title: string; period: Period }[];
  intro: Line | null;
  bullets: Line[] | null;
}

export interface ExperienceLine {
  type: "line";
  period: Period | null;
  text: string;
}

export interface Project {
  name: string;
  period: Period | null;
  link: string | null;
  intro: Line;
  bullets: Line[] | null;
}

export interface TailoredCv {
  schema_version: string;
  header: {
    name: string;
    title: Line;
    location: { city: string | null; time_zone: string | null; work_format: string | null };
    contacts: { phone: string | null; email: string | null; linkedin: string | null; github: string | null };
  };
  summary: Line[];
  competencies: Line[] | null;
  skills: Line[] | null;
  experience: (Job | ExperienceLine)[] | null;
  projects: Project[] | null;
  education: { title: string; institution: string | null; year: string | null }[] | null;
  hobbies: Line[] | null;
}

export interface LoadedCv {
  cv: TailoredCv;
  /** SHA-256 of the bytes of the file, lowercase hex. */
  sha256: string;
}

const MAJOR_VERSION = "1";
/** The contract belongs to the writer. Its schema is data, so reading it is not an import of its code. */
const SCHEMA_PATH = fileURLToPath(new URL("../../tailor-cv/contract/cv.schema.json", import.meta.url));

/** The schema for a consumer: a newer minor version may add keys, so unknown keys are allowed. */
function allowUnknownKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(allowUnknownKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, child]) => !(key === "additionalProperties" && child === false))
      .map(([key, child]) => [key, allowUnknownKeys(child)]),
  );
}

let compiled: ((value: unknown) => string[]) | undefined;

function checkSchema(value: unknown): string[] {
  if (!compiled) {
    const schema = allowUnknownKeys(JSON.parse(readFileSync(SCHEMA_PATH, "utf8"))) as SchemaObject;
    // The major version is checked in `parseCv`; the minor one does not matter.
    schema.properties.schema_version = { type: "string" };
    compiled = compileSchema(schema);
  }
  return compiled(value);
}

/** Checks the bytes of a cv.json: the major version, then the schema. `name` is the file in the messages. */
export function parseCv(bytes: Uint8Array, name: string): LoadedCv {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    throw new PdfCreatorError(`${name} is not JSON: ${(error as Error).message}`);
  }
  const version = (value as { schema_version?: unknown } | null)?.schema_version;
  if (typeof version !== "string" || !/^\d+\.\d+$/.test(version)) {
    throw new PdfCreatorError(`${name} is not a tailored CV: it has no schema_version "<major>.<minor>"`);
  }
  if (version.split(".")[0] !== MAJOR_VERSION) {
    throw new PdfCreatorError(`${name} has schema_version ${version}; this PDF creator reads version ${MAJOR_VERSION}.x`);
  }
  const violations = checkSchema(value);
  if (violations.length > 0) {
    throw new PdfCreatorError(`${name} breaks the tailored CV contract:\n${violations.map((violation) => `- ${violation}`).join("\n")}`);
  }
  return { cv: value as TailoredCv, sha256: createHash("sha256").update(bytes).digest("hex") };
}
