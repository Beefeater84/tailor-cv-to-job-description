# Validation: #79 Look-alike search from example vacancies

## Tools
In `app/`, `vacancy-search/`, `tailor-cv/`, `vacancy-reader/`, `pdf-creator/`: `npm run typecheck`, `npm run lint`, `npm test`.

## Checklist
- [ ] All modules are clean: auto: the commands above
- [ ] Only `app/` imports other modules, through `index.ts`: auto: grep
- [ ] A proposal starts no search and changes no saved filters: auto: test
- [ ] A made up country, size or language in a proposal is refused: auto: test
- [ ] Filters saved from a proposal are of kind `examples`, others of kind `filters`: auto: test
- [ ] A database and groups of before this branch work: auto: test
- [ ] An example is never listed as similar to itself: auto: test
- [ ] The way on the page, wide and narrow, light and dark: manual
- [ ] The proposal and the order are sensible on real vacancies: manual, by the orchestrator

## Smoke test
In a temporary data folder with invented data: a group with 3 vacancies and a found list, prepare the step, write a result by hand, accept it, see the proposal on the page, save it edited, see the order by similarity.
