# Context: #79

## Code map
- `vacancy-search/src/rank/index.ts`: `rankGroup(store, root, groupId, candidate)`, `rankVacancies`, `inFinalOrder`, `bandOf`. `skills.ts` `askedSkills(vocabulary, vacancy, tags)` with the strength of each skill; `vocabulary.ts` `newVocabulary`; `profession.ts` `titleMatcherFor(roles)`. Several fixes made it safe against hostile texts: keep each pass linear.
- `vacancy-search/src/run/search.ts`: `getFilters`, `saveFilters` (one source with `FILTERS_ID`, kind `filters`), `priceBasis`. `run/found.ts` `listFound` (a vacancy of the group counts as taken by address). `run/group.ts` `openGroup`.
- `vacancy-search/src/contract/types.ts` `GroupSource`: kind `examples` with `example_vacancy_ids` exists and is validated, nothing writes it yet. `contract/group-search.schema.json`.
- `vacancy-search/src/storage/migrations.ts`: version 6. `groups.ts` `saveGroupSource`, `removeGroup`.
- `app/src/rank/`: the pattern of a step in `app/`: `step.ts`, `check.ts`, `open.ts`, `commands.ts`, `prompt.md`, `cli.ts`, `rank.test.ts`. `view.ts` and `worker.ts`: what the page gets, made in a thread; `app/src/rankings.ts` keeps it by version.
- `tailor-cv/src/storage/index.ts`: `readGroup`, vacancies of the group in `data/vacancies/<id>/vacancy.json` (contract 1.x: title, company, tags, description; no country, format or seniority as fields).
- `tailor-cv/src/groups/launch.ts`: `rankingLaunch` beside `prepareLaunch`. `app/src/readings.ts` and `groups.ts` `/assess`: how a started window is followed and ends.
- `app/src/public/`: `search-panel.js`, `search-view.js` (the filter form), `found-list.js`, `found-view.js` `chooseFound` (orders), `rank-view.js`, `rank-panel.js`.
- `.claude/skills/rank-vacancies/SKILL.md`: pattern of the skill.

## Conventions
- Contracts: every key present, `null` means no value, never an empty list. A released migration never changes.
- Texts of vacancies are untrusted: only in input files. Quotes in whole words. Counts and similarity only by code.
- The hash of what the model was given makes a result outdated; nothing is deleted silently.
- Browser files need an `asset(...)` route; no inline script or style; plain English without ids or commands.
- Only `app/` imports other modules, through `index.ts`. Tests: offline, temporary folders, invented data.

## Limits of ADRs
- 34: no model call in code; the agent never changes a group on its own. 60: visible window, fixed words on the command line.
- 75: only `src/storage/` knows SQL; `group.json` is the only truth about the group. 76: missing data never drops a vacancy.
- 77: a price is good for the filters it was shown for. 78: two stages, final order, open batches.
