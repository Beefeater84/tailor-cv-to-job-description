# Validation: #75 Contracts for vacancy search

## Tools

- `tsc`, `eslint`, `node:test` through `tsx`, in every module

## Checklist

- [ ] The new module is clean — auto: `cd vacancy-search && npm ci && npm run typecheck && npm run lint && npm test`
- [ ] The vacancy reader is clean — auto: `cd vacancy-reader && npm run typecheck && npm run lint && npm test`
- [ ] The writer is clean — auto: `cd tailor-cv && npm run typecheck && npm run lint && npm test`
- [ ] Only the storage folder of `vacancy-search` uses SQL — auto: `grep -rln "node:sqlite" vacancy-search/src` lists only files in `src/storage/`
- [ ] No module imports code of another one (JSON schemas read as data are allowed) — auto: `grep -rnE "from \"(\.\./)+(tailor-cv|vacancy-reader|pdf-creator|vacancy-search)/" */src | grep -v "\.json\""` finds nothing
- [ ] The vacancy reader still writes version 1.0 — auto: `grep -n "CONTRACT_VERSION =" vacancy-reader/src/contract/build.ts`
- [ ] No real data in the repository: examples and tests hold invented companies only — auto: read the examples and test data of the diff
- [ ] No fields for names or e-mail addresses of recruiters in the found vacancy — auto: read `vacancy-search/contract/found-vacancy.schema.json`

## Smoke tests

- In a temporary data folder: store the example found vacancy, convert it, add it to a new group with `vacancy:add` of `tailor-cv`, and see it in `group:list`.
