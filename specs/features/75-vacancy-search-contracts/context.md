# Context: #75 Contracts for vacancy search

## Code map

- `tailor-cv/src/contract/schema.ts` — `compileSchema(schema): (value) => string[]` (ajv allErrors, strict, allowUnionTypes; formats date, date-time, email, uri; the cast for ajv-formats), `consumerSchema(schema)` (any 1.x, unknown keys allowed; needs `properties.schema_version.const` and `$id`)
- `tailor-cv/src/contract/error.ts` — `ContractError(contract, violations)`
- `tailor-cv/src/contract/writer/validate.ts` — private `validator(name, schema, references)` returns a strict function plus `.consumer`; lines 88-120 `validateVacancy` with an inline schema, `extracted_by` enum at line 96, version pattern `^1\.[0-9]+$`
- `tailor-cv/src/contract/writer/types.ts:12` — `Vacancy.extracted_by: "rule" | "llm"`
- `tailor-cv/src/contract/writer/writer.test.ts:301-315` — reads the reader's schema file, compares required keys
- `tailor-cv/src/contract/types.ts` — `Search.work_formats: ("on_site" | "hybrid" | "remote")[]`: the vocabulary for work formats
- `tailor-cv/src/storage/files.ts` — `defaultDataRoot()` (`TAILOR_CV_DATA`, else `../../../data/` from the file), `StorageError(code, message)`, `isSafeId(id)`, `slug(text, max)`
- `tailor-cv/src/storage/vacancies.ts:53` — `addVacancy(root, value)`; id from company and title plus 10 hex characters of the SHA-256 of the normalized `source_url`; line 99: only `llm` forces a confirmation of the extraction
- `tailor-cv/src/storage/inputs.ts` — `vacancyHash(vacancy)` covers every key except `fetched_at`: a changed `schema_version` or `extracted_by` makes the stored analysis stale
- `tailor-cv/src/storage/testing.ts` — `emptyRoot(t)`, `exampleRoot(t)`
- `tailor-cv/src/commands/vacancy-add.ts` — `vacancy:add <vacancy.json> [<group-id>]`, with `--data`
- `tailor-cv/src/writer/overview.ts:81` — "The page was read by a model" for `llm`
- `vacancy-reader/src/contract/build.ts` — `CONTRACT_VERSION = "1.0"`, `buildContract(fields, source)`, `serializeContract(contract)`; `validate.ts` — `validateContract(value)` strict
- `vacancy-reader/contract/vacancy.schema.json` — version const `"1.0"`, `extracted_by` enum at line 22; 11 required keys
- `vacancy-reader/src/contract/contract.test.ts:141-150` — exact messages for `extracted_by: "manual"` and versions 2.0, 0.9
- `vacancy-reader/src/rules/types.ts:2` — `ExtractionMethod = "rule" | "llm"`: how the reader itself extracts; it does not get `api`
- `vacancy-reader/src/site.ts` — `siteKey(url)`: host without `www.`, lowercased; the meaning of `site`
- `pdf-creator/src/cv.ts` — reads a schema of another module as data with `readFileSync`

## Patterns to follow

- `package.json`, `tsconfig.json`, `eslint.config.js`, `.gitignore` — like `pdf-creator/` (without browser scripts), dependency versions as in `tailor-cv/`
- JSON Schema — like `tailor-cv/contract/group.schema.json`; nullable fields like `vacancy-reader/contract/vacancy.schema.json`
- types and validators — like `tailor-cv/src/contract/writer/{types,validate}.ts`
- contract test — like `tailor-cv/src/contract/contract.test.ts` (example valid, every property described, violations listed)
- storage and its test — like `tailor-cv/src/storage/{files,groups}.ts`, `storage.test.ts`
- contract README — like `vacancy-reader/contract/README.md` and `tailor-cv/contract/writer.md`
- ADR — `.claude/templates/sdd/adr.md`, example `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`

## Conventions

- Contracts (ADR 8): every key is present, `null` means no value, a list or a string is never empty; `schema_version` "1.0"; the producer is strict, the consumer checks the major version. Draft-07, `$id` `https://github.com/Beefeater84/tailor-cv-to-job-description/<module>/contract/<name>.schema.json`, snake_case keys, a `description` on every property.
- Modules import no code from each other (ADR 34). Copy small helpers; reading another module's schema or running its command in a test is allowed.
- Imports with `.ts`, `import type` for types, JSON with `with { type: "json" }`, `noUncheckedIndexedAccess` is on, dependency versions are exact.
- A file starts with a comment that says what it is for. A test file starts with a "Cases:" list and is next to the code as `*.test.ts`.
- Storage functions are synchronous and take the data root (here: the open store) first; the time comes in as `options.now`.
- `node:sqlite` in Node 24.13 works without a flag and prints an ExperimentalWarning; types are in `@types/node` 24.19.2. `PRAGMA user_version` starts at 0.
- Vacancy texts are untrusted: only bound parameters in SQL.
- Only invented companies and people in examples and tests. Real collected data in `data/work/` must not be copied into the repository.
- All project files are in English. No CI and no root `package.json`; modules are listed by hand in `README.md`, `README.ru.md`, `specs/tech-stack.md`, `specs/AGENT.md`, `specs/mission.md`.
- Accepted ADRs are not edited.

## Gaps found during implementation
