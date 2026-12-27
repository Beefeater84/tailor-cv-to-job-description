# Context: #76 Collection

## Code map

- `vacancy-search/contract/README.md`, `vacancy-search/README.md`, `specs/decisions/75-vacancy-search-storage-and-contracts.md` — read first
- `vacancy-search/src/contract/index.ts` — types and validators; `foundVacancyId(company, title, opening?)`; `toVacancyContract(found)`
- `vacancy-search/src/storage/index.ts` — `openStore(root?)`, `saveFoundToGroup(store, groupId, values)` (all or nothing), `findPostingOwner(store, source, sourceId)`, `getFoundVacancy`, `addRun`, `updateRun`, `listRuns(store, groupId | null)`, `getGroupSearch`, `saveGroupSource`, `setMark`, `listGroupFound`
- `vacancy-search/src/storage/testing.ts` — test helpers
- `vacancy-reader/src/rules/markdown.ts` — turndown set-up for vacancy HTML (compact lists, shifted headings, tidy): copy what is needed; the package and its version are in `vacancy-reader/package.json`
- `vacancy-reader/src/fallback/env.ts` — reading `.env` with `parseEnv` of `node:util`, only from an entry point
- `vacancy-reader/src/fetch/` — how the reader handles a worker that died (`crashed`)
- `tailor-cv/src/commands/{command,storage-command,group-add}.ts`, `tailor-cv/src/cli.ts` — style of commands; exit code 2 for wrong usage, 1 for an error; `--data` wins over `TAILOR_CV_DATA`
- `data/work/market-trial/{collect,apify,run_apify}.py` (gitignored) — working trial: endpoints, fields, actor input. `apify10.json`, `apify300.json`, `all.json` are real answers: look at the shapes, copy nothing from them

## Facts about the sources

- Apify API: `POST /v2/acts/fantastic-jobs~advanced-linkedin-job-search-api/runs?maxTotalChargeUsd=<n>`, `GET /v2/actor-runs/<id>?waitForFinish=60`, `GET /v2/datasets/<id>/items?clean=true&format=json`, `GET /v2/users/me/limits` (`limits.maxMonthlyUsageUsd`, `current.monthlyUsageUsd`), `GET /v2/acts/<id>` (`pricingInfos`, the last one that has started: `apify-default-dataset-item` 0.005 USD on the free plan, `apify-actor-start` 0.01, tiers FREE, BRONZE, ...). `usageTotalUsd` of a run is final only some seconds after it ends.
- Actor input: `timeRange` (`1h`, `24h`, `7d`, `6m`), `limit` (10 to 5000), `titleSearch`, `titleExclusionSearch`, `locationSearch` (English country names), `aiWorkArrangementFilter` (`On-site`, `Hybrid`, `Remote OK`, `Remote Solely`), `organizationEmployeesGte` / `Lte`, `aiLanguageFilter` (English names of languages), `aiExperienceLevelFilter` (`0-2`, `2-5`, `5-10`, `10+`), `organizationExclusionSearch`, `removeAgency`, `datePostedAfter` (`YYYY-MM-DD`), `descriptionType` (`text`, `html`).
- `locations_derived` is wrong at times (Munich became Brandenburg): use `locations_normalized` and `locations_normalized_structured`. `seniority` comes in the language of the site ("Berufserfahren", "Intermedio"). `ai_*` fields are guesses of a model of the source. One agency posted the same role for places in Bolivia under a search for Europe, so countries are checked by code again.
- Results come newest first. 300 records gave 169 different roles.
- Ashby `https://api.ashbyhq.com/posting-api/job-board/<board>?includeCompensation=true`; Greenhouse `https://boards-api.greenhouse.io/v1/boards/<board>/jobs?content=true` (content is HTML escaped once more); Lever `https://api.lever.co/v0/postings/<board>?mode=json`. No key. OpenAI, Databricks and others hold many hundreds of postings.
- Likeness of texts (share of common words in order): copies 0.83 to 1.0, different openings with one title at most 0.55.

## Conventions

- As in `specs/features/75-vacancy-search-contracts/context.md` ("Conventions").
- Keys only in `.env` of the module; the rule is in `CLAUDE.md`. Never print the token.
- Tests are offline and fast (seconds): a local HTTP server on 127.0.0.1 or an injected fetch; invented companies only.
- Real Apify calls are made only by the orchestrator, not by implementers.

## Gaps found during implementation
