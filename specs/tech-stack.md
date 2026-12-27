# Tech Stack

Each choice below is recorded as an ADR in `specs/decisions/` when it is made, and this file is updated to match.

## Languages & Frameworks

- Language: TypeScript. Runtime: Node 24. Package manager: npm (ADR `6-typescript-node-stack`).
- Browser automation: Playwright, headless Chromium.
- User interface: the module `app/`, one `node:http` server bound to 127.0.0.1:4781, with plain HTML, CSS and browser JS, no framework and no build step (ADRs `18-runs-page-local-server`, `77-one-app-module`). It is the only module that imports code of other modules, through their `index.ts` entry points, and it starts the vacancy search as a separate process. The ranking of found vacancies runs in a worker thread of the server (ADR `78-ranking-and-market-map`).
- Each pipeline stage is its own top-level module with its own `package.json`. The vacancy reader is `vacancy-reader/` (ADR `6-vacancy-reader-module`). The writer is `tailor-cv/`. The PDF creator is `pdf-creator/`. The vacancy search is `vacancy-search/` (ADR `75-vacancy-search-storage-and-contracts`).
- Form of the agent: a Claude Code skill over the CLI of `tailor-cv/` for now (ADR `34-vacancy-groups-and-writer-pipeline`). Open: the form of the later paid service.

## Infrastructure & Deployment

The agent runs locally on the user's machine (ADR `3-local-agent-playwright-user-session`). No hosting or deployment. CI/CD not set up yet.

## Key Dependencies

- **Default source CV**: `https://cv.tony-m.dev/llms-full.txt`, built and deployed by the `index-cv` repository (`Beefeater84/index-cv`, S3 + CloudFront). Plain text in the llmstxt.org style: summary, projects, skills with evidence. Read into the candidate profile by `tailor-cv/src/cv-reader/` with plain code, no LLM and no extra dependency. A short index is at `https://cv.tony-m.dev/llms.txt`.
- **LLM, vacancy reader**: Anthropic API, Claude Haiku 5.5 (`claude-haiku-5-5`), key `ANTHROPIC_API_KEY` (environment or `vacancy-reader/.env`). Used only as the fallback for a vacancy from a site without a rule (ADR `12-llm-fallback-extraction`).
- **LLM, writer**: the connected agent under the user's subscription, Claude Code for now. The code of `tailor-cv/` calls no LLM API (ADR `34-vacancy-groups-and-writer-pipeline`). The same agent reads the best found vacancies, a step in `app/src/rank/` (ADR `78-ranking-and-market-map`), and proposes filters from the vacancies of a group, a step in `app/src/similar/` (ADR `79-look-alike-search`).
- **Vacancy pages**: job description pages on the internet, opened with **Playwright** using the user's browser session (ADR `3-local-agent-playwright-user-session`). Text is extracted with per-site parsing rules (ADR `3-site-parsing-rules-from-examples`): one declarative TypeScript rule per site in `vacancy-reader/rules/<site>.ts`, run on the saved HTML with a static parser (ADR `10-site-parsing-rule-format`). A site without a rule goes to an LLM fallback (ADR `12-llm-fallback-extraction`).
- **Test data (vacancy examples)**: `vacancy-reader/examples/index.yaml` and `vacancy-reader/examples/<site>/<company>-<role>/{expected.md,page.html}`. Layout in `decisions/6-vacancy-reader-module.md`. `expected.md` is the human-reviewed reference extracted vacancy document (Markdown with YAML front matter) that the site rule must reproduce from `page.html` (ADR `10-site-parsing-rule-format`).
- **Contract validation, vacancy reader**: `ajv` and `ajv-formats` check `vacancy.json` against `vacancy-reader/contract/vacancy.schema.json` (ADR `8-vacancy-output-contract`).
- **Contract validation, candidate profile**: `ajv` and `ajv-formats` check the profile against `tailor-cv/contract/profile.schema.json`, then code checks the references between objects (ADR `30-candidate-profile-contract`).
- **Contract validation, vacancy search**: `ajv` and `ajv-formats` check the records of a search against `vacancy-search/contract/*.schema.json`, then code checks what a schema cannot say (ADR `75-vacancy-search-storage-and-contracts`).
- **SQLite**: `node:sqlite`, built into Node 24 and experimental there. Only `vacancy-search/src/storage/` uses it; `better-sqlite3` is the replacement if needed (same ADR).
- **Job sources, free**: the public job board APIs of Ashby, Greenhouse and Lever, without a key. The companies are listed in `vacancy-search/src/sources/boards/boards.json` (ADR `76-collection-sources-cost-and-duplicates`).
- **Job sources, paid**: LinkedIn through the Apify actor `fantastic-jobs/advanced-linkedin-job-search-api`, key `APIFY_TOKEN` (environment or `vacancy-search/.env`). A run starts only with an accepted maximum cost (same ADR).
- **Markdown of found vacancies**: `turndown` turns the HTML of a source into Markdown.
- **PDF text**: `pdfjs-dist` (Mozilla's PDF.js) extracts the text of an uploaded PDF CV in `tailor-cv/src/cv-reader/pdf-cv/`. No OCR.
- **Contract validation, writer**: the files between the writer's steps (`tailor-cv/contract/writer.md`) are checked the same way, then against each other and the profile (ADR `34-vacancy-groups-and-writer-pipeline`).
- **PDF rendering**: an HTML and CSS template printed with headless Chromium through Playwright, in the module `pdf-creator/`. The font is Carlito (`@fontsource/carlito`, SIL Open Font License), embedded in the file. `pdf-lib` sets the metadata.
- **PDF checks**: `pdfjs-dist` (Mozilla's PDF.js) reads the finished file for `pdf-report.json`, checked with `ajv` against `pdf-creator/contract/pdf-report.schema.json`.

## Database Schema

Personal data and results are in `data/`, gitignored. The profile, the vacancies, the groups and the CVs are files (ADR `34-vacancy-groups-and-writer-pipeline`). What a search keeps is numerous and searched, so it is in one SQLite database, `data/search.sqlite` (ADR `75-vacancy-search-storage-and-contracts`).

| Table | Holds |
|---|---|
| `found_vacancy` | A found vacancy with its postings |
| `posting` | Which found vacancy a posting (source and id in the source) belongs to |
| `run` | A search run, with its group while the group has search data, the process that works on it, and its warnings |
| `group_source` | A source of a group: its filters, and examples when they were derived from them |
| `group_found` | The found list of a group: the mark of each found vacancy |
| `assessment` | What the model said about a found vacancy of a group, with the hashes of the vacancy and of the profile it was given |
| `filter_proposal` | The filters a model has proposed for a group from its vacancies, until they are saved or discarded |
| `group_instance` | Which group the search data belongs to: the group id with the `created_at` of its `group.json` |

The columns and the numbered migration steps are in `vacancy-search/src/storage/migrations.ts`; the version is `PRAGMA user_version`. `group.json` stays the only truth about what is in a group.

## Key Flows

Main flow, from the project diagram:

```
vacancy URLs, collected into a group
  → Vacancy reader: fetch each page, parse it
  → vacancy.json (vacancy contract v1, see vacancy-reader/contract/README.md)

vacancies of a group (optional)
  → the connected agent proposes filters, code checks them
    (button on the page, or the skill similar-vacancies over npm run similar:prepare and similar:accept in app/)
  → the candidate changes and saves them → filters of the group

filters of a group
  → Vacancy search: npm run search:run in vacancy-search/, one run for each job source
  → found list of the group, in data/search.sqlite (contracts in vacancy-search/contract/README.md)
  → ranking: an estimate by code for all and the market map; the connected agent reads the best
    (button on the page, or the skill rank-vacancies over npm run rank:prepare and rank:accept in app/)
  → similarity to the vacancies of the group, by code
  → the candidate takes a vacancy → vacancy.json (v1.1, extracted_by: api) → the group

source CV (llms-full.txt)
  → CV reader: npm run cv:read in tailor-cv/
    or a PDF: npm run cv:pdf-prepare → the connected agent extracts → npm run cv:pdf-accept
  → data/profile/profile.json (profile contract v1, see tailor-cv/contract/README.md) + coverage.json

vacancy.json
  → Writer: + candidate profile (from the source CV, e.g. llms-full.txt ~150 KB, and the candidate's answers in the chat)
            + CV rules
            (Claude Code skill tailor-cv over the commands of tailor-cv/)
            analysis per vacancy → merged requirements → match → confirmation → writing → validator → humanizer → validator
  → tailored CV (cv.json); cover letter on request
  → PDF creator: npm run pdf in pdf-creator/, layout after the CV design sample
  → CV.pdf + pdf-report.json (facts for the validator, see pdf-creator/contract/README.md)
  → Validator again: the checks that need the printed file → report.json
```

## Checks

Run in order, from the repository root. Tests are added where logic is non-trivial. `npm test` runs the site rules on all vacancy examples, offline.

```bash
cd vacancy-reader && npm ci
npm run typecheck
npm run lint
npm test
```

The writer module `tailor-cv/` has the same checks. `npm test` checks the contracts on their examples, the storage of `data/`, the changes of the profile, the writer's steps, the validator and the humanizer in temporary folders with the example data as the agent, and runs the CV reader on a synthetic index CV and on PDFs of invented candidates with a stored agent answer, offline.

```bash
cd tailor-cv && npm ci
npm run typecheck
npm run lint
npm test
```

The PDF creator `pdf-creator/` has the same checks. `npm test` prints CVs of invented candidates with Chromium and reads the PDFs back, offline; it needs `npm run setup` once.

```bash
cd pdf-creator && npm ci
npm run setup
npm run typecheck
npm run lint
npm test
```

The vacancy search `vacancy-search/` has the same checks. `npm test` checks the contracts on their examples, the storage in temporary folders, the filters and duplicates, the sources against a local server with invented answers, the runs and commands with fake sources, and the conversion of a found vacancy into `vacancy.json`, offline. No test calls a paid source.

```bash
cd vacancy-search && npm ci
npm run typecheck
npm run lint
npm test
```

The user interface `app/` has the same checks. It needs `npm ci` in `tailor-cv/`, `vacancy-reader/` and `vacancy-search/` too. `npm test` checks the pages over HTTP with fake sources and temporary folders, offline.

```bash
cd app && npm ci
npm run typecheck
npm run lint
npm test
```

## Smoke Tests

None yet. The planned end-to-end check: run the agent on a group of real vacancy URLs and verify that it produces a PDF CV, that the CV follows the design sample, and that every fact in the CV can be found in the candidate profile.

## Constraints

- All code, comments, documentation and output in English.
- The candidate profile (the default source CV is ~150 KB) must fit into the model's context together with the rules and the vacancy, or be pre-filtered.
- Do not commit the candidate's personal data into this repository.
- Do not commit the user's cookies or browser profile.
