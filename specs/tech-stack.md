# Tech Stack

Each choice below is recorded as an ADR in `specs/decisions/` when it is made, and this file is updated to match.

## Languages & Frameworks

- Language: TypeScript. Runtime: Node 24. Package manager: npm (ADR `6-typescript-node-stack`).
- Browser automation: Playwright, headless Chromium.
- Vacancy reader runs page: `node:http` server bound to 127.0.0.1, with plain HTML, CSS and browser JS, no framework and no build step (ADR `18-runs-page-local-server`).
- Each pipeline stage is its own top-level module with its own `package.json`. The vacancy reader is `vacancy-reader/` (ADR `6-vacancy-reader-module`). The writer is `tailor-cv/`. The PDF creator is `pdf-creator/`.
- Form of the agent: a Claude Code skill over the CLI of `tailor-cv/` for now (ADR `34-vacancy-groups-and-writer-pipeline`). Open: the form of the later paid service.

## Infrastructure & Deployment

The agent runs locally on the user's machine (ADR `3-local-agent-playwright-user-session`). No hosting or deployment. CI/CD not set up yet.

## Key Dependencies

- **Default source CV**: `https://cv.tony-m.dev/llms-full.txt`, built and deployed by the `index-cv` repository (`Beefeater84/index-cv`, S3 + CloudFront). Plain text in the llmstxt.org style: summary, projects, skills with evidence. Read into the candidate profile by `tailor-cv/src/cv-reader/` with plain code, no LLM and no extra dependency. A short index is at `https://cv.tony-m.dev/llms.txt`.
- **LLM, vacancy reader**: Anthropic API, Claude Haiku 5.5 (`claude-haiku-5-5`), key `ANTHROPIC_API_KEY` (environment or `vacancy-reader/.env`). Used only as the fallback for a vacancy from a site without a rule (ADR `12-llm-fallback-extraction`).
- **LLM, writer**: the connected agent under the user's subscription, Claude Code for now. The code of `tailor-cv/` calls no LLM API (ADR `34-vacancy-groups-and-writer-pipeline`).
- **Vacancy pages**: job description pages on the internet, opened with **Playwright** using the user's browser session (ADR `3-local-agent-playwright-user-session`). Text is extracted with per-site parsing rules (ADR `3-site-parsing-rules-from-examples`): one declarative TypeScript rule per site in `vacancy-reader/rules/<site>.ts`, run on the saved HTML with a static parser (ADR `10-site-parsing-rule-format`). A site without a rule goes to an LLM fallback (ADR `12-llm-fallback-extraction`).
- **Test data (vacancy examples)**: `vacancy-reader/examples/index.yaml` and `vacancy-reader/examples/<site>/<company>-<role>/{expected.md,page.html}`. Layout in `decisions/6-vacancy-reader-module.md`. `expected.md` is the human-reviewed reference extracted vacancy document (Markdown with YAML front matter) that the site rule must reproduce from `page.html` (ADR `10-site-parsing-rule-format`).
- **Contract validation, vacancy reader**: `ajv` and `ajv-formats` check `vacancy.json` against `vacancy-reader/contract/vacancy.schema.json` (ADR `8-vacancy-output-contract`).
- **Contract validation, candidate profile**: `ajv` and `ajv-formats` check the profile against `tailor-cv/contract/profile.schema.json`, then code checks the references between objects (ADR `30-candidate-profile-contract`).
- **PDF text**: `pdfjs-dist` (Mozilla's PDF.js) extracts the text of an uploaded PDF CV in `tailor-cv/src/cv-reader/pdf-cv/`. No OCR.
- **Contract validation, writer**: the files between the writer's steps (`tailor-cv/contract/writer.md`) are checked the same way, then against each other and the profile (ADR `34-vacancy-groups-and-writer-pipeline`).
- **PDF rendering**: an HTML and CSS template printed with headless Chromium through Playwright, in the module `pdf-creator/`. The font is Carlito (`@fontsource/carlito`, SIL Open Font License), embedded in the file. `pdf-lib` sets the metadata.
- **PDF checks**: `pdfjs-dist` (Mozilla's PDF.js) reads the finished file for `pdf-report.json`, checked with `ajv` against `pdf-creator/contract/pdf-report.schema.json`.

## Database Schema

None. The agent works from files and URLs. No database is planned. Personal data and results are in `data/`, gitignored (ADR `34-vacancy-groups-and-writer-pipeline`).

## Key Flows

Main flow, from the project diagram:

```
vacancy URLs, collected into a group
  → Vacancy reader: fetch each page, parse it
  → vacancy.json (vacancy contract v1, see vacancy-reader/contract/README.md)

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

The writer module `tailor-cv/` has the same checks. `npm test` checks the contracts on their examples, the storage of `data/`, the changes of the profile, the writer's steps, the validator, the humanizer and the groups page over HTTP in temporary folders with the example data as the agent, and runs the CV reader on a synthetic index CV and on PDFs of invented candidates with a stored agent answer, offline.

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

## Smoke Tests

None yet. The planned end-to-end check: run the agent on a group of real vacancy URLs and verify that it produces a PDF CV, that the CV follows the design sample, and that every fact in the CV can be found in the candidate profile.

## Constraints

- All code, comments, documentation and output in English.
- The candidate profile (the default source CV is ~150 KB) must fit into the model's context together with the rules and the vacancy, or be pre-filtered.
- Do not commit the candidate's personal data into this repository.
- Do not commit the user's cookies or browser profile.
