# Validation: #77 Single user interface

## Tools

- `tsc`, `eslint`, `node:test`; a browser for the manual part

## Checklist

- [ ] The app is clean — auto: `cd app && npm ci && npm run typecheck && npm run lint && npm test`
- [ ] The other modules are clean — auto: typecheck, lint and test in `tailor-cv`, `vacancy-reader`, `vacancy-search`
- [ ] No module but `app/` imports code of another one — auto: `grep -rnE "from \"(\.\./)+(tailor-cv|vacancy-reader|pdf-creator|vacancy-search|app)/" tailor-cv/src vacancy-reader/src vacancy-search/src pdf-creator/src | grep -v "\.json\""` finds nothing
- [ ] `app/` imports only entry points of modules — auto: read the imports
- [ ] A change needs the right `Host`, `Origin` and JSON — auto: tests
- [ ] A paid search cannot start without the accepted sum, also by a direct request — auto: tests
- [ ] No key reaches the page, a command line or a log — auto: read the code
- [ ] The tests of the old pages moved and none was dropped without a reason — auto: compare with `git show staging:tailor-cv/src/ui/ui.test.ts` and `staging:vacancy-reader/src/ui/*.test.ts`
- [ ] The whole way works in the browser, light and dark, wide and narrow — manual: done by the orchestrator in a temporary data folder

## Smoke tests

- Start `npm run ui` in `app/` with a temporary data folder, create a group, search the free boards, take two vacancies, see them in the group.
