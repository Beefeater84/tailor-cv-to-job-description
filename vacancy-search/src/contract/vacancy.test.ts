// From a found vacancy to the vacancy contract of the vacancy reader.
// Cases:
// - the example, converted, matches the schema of the vacancy reader, with every key in its order;
// - the posting that gave the text gives the URL and the site; names are one line, the text keeps its inner spaces;
// - no skills give null tags.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SchemaObject } from "ajv";
import { toVacancyContract } from "./index.ts";
import type { FoundVacancy } from "./index.ts";
import { compileSchema } from "./schema.ts";

function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
}

// The schema of the other module is read as data.
const readerSchema = read<SchemaObject & { required: string[] }>("../../../vacancy-reader/contract/vacancy.schema.json");
const violations = compileSchema(readerSchema);
const example = (): FoundVacancy => read("../../contract/examples/found-vacancy.example.json");

test("the converted example matches the schema of the vacancy reader", () => {
  const found = example();
  const vacancy = toVacancyContract(found);
  assert.deepEqual(violations(vacancy), []);
  assert.deepEqual(Object.keys(vacancy), readerSchema.required);
  assert.deepEqual(vacancy, {
    schema_version: "1.1",
    source_url: found.postings[0]?.url,
    site: "jobs.nimbus-ledger.example",
    extracted_by: "api",
    fetched_at: found.last_seen_at,
    title: found.title,
    company: found.company.name,
    hiring_manager: null,
    company_description: null,
    tags: found.skills,
    description: found.description,
  });
});

test("values are brought to the form of the contract", () => {
  const found = example();
  found.postings.reverse();
  found.postings[1]!.url = "https://WWW.Careers.example/view/1";
  found.title = " Senior\nEngineer ";
  found.company.name = "Nimbus  Ledger";
  found.description = "\n- One\n  - Two\n";
  found.skills = null;
  const vacancy = toVacancyContract(found);
  assert.deepEqual(violations(vacancy), []);
  assert.equal(vacancy.source_url, "https://WWW.Careers.example/view/1");
  assert.equal(vacancy.site, "careers.example");
  assert.equal(vacancy.title, "Senior Engineer");
  assert.equal(vacancy.company, "Nimbus Ledger");
  assert.equal(vacancy.description, "- One\n  - Two");
  assert.equal(vacancy.tags, null);
});
