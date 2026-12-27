# Validation: #76 Collection

## Tools

- `tsc`, `eslint`, `node:test` through `tsx`

## Checklist

- [ ] The module is clean — auto: `cd vacancy-search && npm ci && npm run typecheck && npm run lint && npm test`
- [ ] The other modules are clean — auto: typecheck, lint and test in `vacancy-reader` and `tailor-cv`
- [ ] No test calls a real service — auto: read the tests; `npm test` passes without `.env`
- [ ] The token never reaches an output, an error or a URL — auto: read `vacancy-search/src/sources/apify/` and its tests
- [ ] No paid run without a maximum cost and an explicit flag — auto: tests of the commands
- [ ] No names or contacts of recruiters are stored — auto: test of the Apify mapping
- [ ] No module imports code of another one — auto: `grep -rnE "from \"(\.\./)+(tailor-cv|vacancy-reader|pdf-creator|vacancy-search)/" */src | grep -v "\.json\""` finds nothing
- [ ] Invented companies only in tests and examples; the list of company boards is configuration and names real companies — auto: read the diff

## Smoke tests

- A real search with both sources in a temporary data folder, twice — done by the orchestrator, because it is paid; the result is in the PR
