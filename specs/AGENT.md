# Agent guide to `specs/`

This file tells agents what to read in `specs/`. `README.md` files are for humans.
Do not read the whole folder. Read the base set, then only what the task needs.

## Always read

- `mission.md` — what the project is and its business rules.
- `tech-stack.md` — stack, infrastructure, constraints, code style.
- Accepted decisions in `decisions/`. List them with:

  ```bash
  grep -rl --include='*.md' '^Status: accepted' specs/decisions/
  ```

  Read the title, `Affects` and `Decision` of each. Read the rest only if the task touches it.

## Read by topic

Add a row for each module or doc area when it appears (writer, PDF creator, CV rules, design sample).

| When the task touches | Read |
|---|---|
| The format or content of the default source CV (`llms-full.txt`) | `docs/spec.md` in the `Beefeater84/index-cv` repository |
| `vacancy-reader/`, vacancy examples in `vacancy-reader/examples/` or vacancy rule tests | `vacancy-reader/README.md`, `decisions/6-vacancy-reader-module.md` |
| `app/`: the local server and its pages, or how it uses other modules | `app/README.md`, `decisions/77-one-app-module.md`, `decisions/18-runs-page-local-server.md` (security rules) |
| Site parsing rules in `vacancy-reader/rules/`, the extracted vacancy document or `expected.md` of an example | `vacancy-reader/rules/README.md`, `vacancy-reader/rules/fields.md`, `decisions/10-site-parsing-rule-format.md`, `decisions/12-llm-fallback-extraction.md` |
| The vacancy contract (`vacancy.json`) or the input of the writer | `vacancy-reader/contract/README.md`, `decisions/8-vacancy-output-contract.md` |
| The candidate profile contract (`profile.schema.json`), its validator or a producer of the profile | `tailor-cv/contract/README.md`, `decisions/30-candidate-profile-contract.md`, `tailor-cv/profile-data.md` |
| The CV reader (`tailor-cv/src/cv-reader/`), its coverage report or the `tailor-cv` command line | `tailor-cv/README.md` ("CV reader"), `tailor-cv/contract/README.md`; for the index CV also `docs/spec.md` in the `Beefeater84/index-cv` repository |
| A step the connected agent runs (prompt, work folder, accept) in `tailor-cv/src/agent-step/` | `tailor-cv/src/agent-step/README.md`, `decisions/34-vacancy-groups-and-writer-pipeline.md` |
| Vacancy groups, the writer's steps, `data/`, the tailored CV contract (`cv.json`), or who runs an LLM step | `decisions/34-vacancy-groups-and-writer-pipeline.md`, `tailor-cv/contract/writer.md` |
| The pages of the vacancy groups and the search (`app/src/`), what they show (`tailor-cv/src/groups/`), or how Claude Code is started | `decisions/77-one-app-module.md`, `decisions/60-groups-page-and-start-of-the-agent.md` |
| The prompts of the writer, what it sees of the profile, or the rewriting of named places (`tailor-cv/src/writer/`) | `tailor-cv/README.md` ("Writing a CV"), `decisions/58-writer-prompts-selection-and-revision.md` |
| Changing the profile from the chat, its log and history (`tailor-cv/src/profile/`) | `tailor-cv/contract/README.md` ("Changes from the chat"), `decisions/48-profile-change-log-and-history.md` |
| `pdf-creator/`, the layout of the CV or the PDF report contract (`pdf-report.json`) | `pdf-creator/README.md`, `pdf-creator/contract/README.md`; the LAYOUT rules in the comments of the epic "PDF creator" (#5) |
| Checking or scoring a tailored CV, `report.json`, the humanizer | `decisions/43-validator-checks-and-score.md`, `decisions/59-validator-steps-and-report.md`, `tailor-cv/contract/writer.md` ("Report") |
| `tailor-cv/`, its sources in `tailor-cv/sources/` or the CV and cover letter writing rules | `tailor-cv/README.md`, `tailor-cv/sources/README.md` |
| `vacancy-search/`, search filters, found vacancies, search runs, the found list of a group | `vacancy-search/README.md`, `vacancy-search/contract/README.md`, `decisions/75-vacancy-search-storage-and-contracts.md` |
| The ranking of found vacancies, the list of skills, the market map, or their reading by the connected agent (`vacancy-search/src/rank/`, `app/src/rank/`, the skill `rank-vacancies`) | `decisions/78-ranking-and-market-map.md`, `vacancy-search/README.md` ("The list of skills", "How strongly a skill is asked for"), `vacancy-search/contract/README.md` |
| The look-alike search: filters proposed from the vacancies of a group, how similar found vacancies are (`app/src/similar/`, `vacancy-search/src/rank/similar.ts`, the skill `similar-vacancies`) | `decisions/79-look-alike-search.md`, `decisions/78-ranking-and-market-map.md`, `vacancy-search/contract/README.md` |
| Job sources, what a search costs, duplicates, or starting and continuing runs (`vacancy-search/src/{collect,sources,run,commands}/`) | `vacancy-search/README.md`, `decisions/76-collection-sources-cost-and-duplicates.md` |
| `data/search.sqlite` or its tables (`vacancy-search/src/storage/`) | `vacancy-search/README.md` ("Storage"), `decisions/75-vacancy-search-storage-and-contracts.md` |
| The stack, language, runtime or module layout | `decisions/6-typescript-node-stack.md` |

## Feature folders

`features/<id>-<slug>/` holds one task's `plan.md`, `context.md` and `validation.md`.
Read only the folder of the current task. Read another one only when the task context points to it.

## Where decisions go

- Affects only the current task: a deviation comment in its GitHub issue (`## Отклонение от подхода`).
- Changes the approach for other tasks: an ADR in `decisions/<id>-<slug>.md` (template: `.claude/templates/sdd/adr.md`).
- Never edit an accepted ADR. Write a new one and set the old one to `superseded by <file>`.
