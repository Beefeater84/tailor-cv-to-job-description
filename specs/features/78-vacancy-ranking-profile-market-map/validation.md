# Validation: #78 Ranking of found vacancies and the market map

## Tools
In `app/`, `vacancy-search/`, `tailor-cv/`, `vacancy-reader/`, `pdf-creator/`: `npm run typecheck`, `npm run lint`, `npm test`.

## Checklist
- [ ] All modules are clean: auto: the commands above
- [ ] Only `app/` imports other modules, through `index.ts`: auto: grep for imports with `../../<module>/`
- [ ] No code calls a model: auto: grep for new network calls and SDKs
- [ ] A count is never taken from a model result: auto: read the schema of the result
- [ ] A made up quote, a wrong profile reference, a missing and an extra vacancy are refused: auto: tests
- [ ] The step input has no contacts of the candidate: auto: test
- [ ] Stored data of version 5 survives the migration: auto: test
- [ ] Order, reasons, details and map on the page, wide and narrow, light and dark: manual
- [ ] The estimate is sensible on real vacancies: manual, by the orchestrator

## Smoke test
On a temporary data folder with invented data: create a group, add found vacancies, show the ranking and the map, prepare a step, write a result by hand, accept it, see it on the page.
