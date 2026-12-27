# Plan: #75 Contracts for vacancy search

Issue: #75 · Approach: https://github.com/Beefeater84/tailor-cv-to-job-description/issues/75#issuecomment-8119123540
Delivery: -
Later: -

The epic (#74) goes on with collection (#76), the single user interface (#77), ranking (#78) and look-alike search (#79). They all use what is defined here.

## Group 1: Module and contracts

- Task: #75
- Goal: the module `vacancy-search/` exists with versioned contracts for search filters, a found vacancy, a search run and the sources of a group.
- Files: `vacancy-search/{package.json,package-lock.json,tsconfig.json,eslint.config.js,.gitignore}` (create), `vacancy-search/contract/{filters,found-vacancy,run,group-search}.schema.json` (create), `vacancy-search/contract/examples/` (create), `vacancy-search/src/contract/` (create)
- Content of the contracts:
  - **Filters**: titles to include and to exclude, countries (ISO 3166-1 alpha-2), work formats (`on_site`, `hybrid`, `remote`, as in the profile), company size as a range of employees, years of experience as a range, languages of the posting (ISO 639-1), posted within a number of days, companies to exclude, exclude agencies, limit of results. A filter that is not set is `null`. At least one title and a limit are required.
  - **Found vacancy**: id, title, company (name, website, size range, industry, agency or not), full text, language, work format, seniority, years of experience, salary (range, currency, period), skills given by the source, first and last seen, and one or more postings. A posting has the source, its id in the source, URL, locations (text, city, country), dates of publication and expiry. No names or e-mail addresses of recruiters.
  - **Run**: id, source, the filters it used, which filters the source applied and which are applied by code afterwards or cannot be applied, state (`queued`, `running`, `succeeded`, `failed`), times, counts (received, new, already known, dropped by filters), maximum and actual cost in USD, error.
  - **Group search**: the group id, its sources (by filters, or by examples with the example vacancies and the filters derived from them), and the mark of a found vacancy in the group: `new`, `hidden`, `taken` with the vacancy id it got.
- Reuse: `tailor-cv/src/contract/{schema,error}.ts`, `tailor-cv/src/contract/writer/validate.ts` — style, copied, not imported
- Done when: typecheck, lint and tests of the module pass; the examples are valid; a range with the minimum above the maximum, an empty list and an unknown key are rejected with a clear message.
- Complexity: complex

## Group 2: SQLite storage

- Task: #75
- Goal: filters, runs, found vacancies and marks are kept in `data/search.sqlite`, and only one folder of code knows SQL.
- Files: `vacancy-search/src/storage/` (create)
- Behaviour:
  - Opening creates the database or migrates it by numbered steps in one transaction. A database of a newer version is refused with a clear message and is not changed.
  - Saving a found vacancy whose id is known merges its postings and keeps the first seen date. A posting (source and id in the source) belongs to one vacancy.
  - A record is validated before it is written and after it is read.
  - Listing the found vacancies of a group with their marks, by mark; adding results of a run to a group never changes an existing mark.
  - Marks can be changed; `taken` keeps the vacancy id. `group.json` stays the only truth about what is in a group.
  - Everything of one group can be removed (for #77), found vacancies used by other groups stay.
  - Several processes (page, command line) can use the file at the same time.
  - The experimental warning of `node:sqlite` is not shown to the user; other warnings are.
- Reuse: `tailor-cv/src/storage/files.ts` — data root and `TAILOR_CV_DATA`; `tailor-cv/src/storage/testing.ts` — test helpers
- Done when: tests cover a new database, a migration, a newer version, merging of postings, marks, removal of a group and two connections at once.
- Complexity: complex

## Group 3: From a found vacancy to `vacancy.json`

- Task: #75
- Goal: a found vacancy becomes a valid vacancy contract that `tailor-cv` accepts into a group.
- Files: `vacancy-reader/contract/{vacancy.schema.json,README.md}` (change), `vacancy-reader/src/contract/` (change), `tailor-cv/src/contract/writer/{types,validate}.ts` and tests (change), `vacancy-search/src/contract/` (change)
- Behaviour:
  - Version 1.1 of the contract adds `extracted_by: api`: the text came from the interface of a job source. The vacancy reader keeps writing 1.0, so vacancies already stored and their analyses do not become stale. `api` with version 1.0 is invalid.
  - The writer accepts `api` and does not ask to confirm the extraction, as it does for `llm`.
  - The first posting gives `source_url`; `hiring_manager` is `null`.
- Reuse: `vacancy-reader/src/contract/build.ts`
- Done when: the example found vacancy, converted, passes the schema of the vacancy reader and is added by `vacancy:add` in `tailor-cv`; tests of all three modules pass.
- Complexity: normal

## Group 4: Decision and documentation

- Task: #75
- Goal: the decision and the contracts can be read without the code.
- Files: `specs/decisions/75-vacancy-search-storage-and-contracts.md` (create), `vacancy-search/README.md` and `vacancy-search/contract/README.md` (create), `specs/{mission,tech-stack,AGENT}.md`, `README.md`, `README.ru.md` (change)
- Done when: the ADR records SQLite next to the files of `data/`, the border between them, the found list before the group, `extracted_by: api` and why the reader stays at 1.0; mission and tech stack no longer say that search is out of scope and that there is no database.
- Complexity: normal
