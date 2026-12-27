# Context: #77 Single user interface

## Code map

- `tailor-cv/src/ui/server.ts` — routes, actions create, rename, add, remove, run; `createUiServer(options)`, `startUiServer(options, port)`, port 4781
- `tailor-cv/src/ui/http.ts` — `ownOrigin`, `checkChange`, `readBody`, `send`, `sendJson`, headers; `HttpError`
- `tailor-cv/src/ui/view.ts` — `groupEntries`, `groupView`, `vacancyEntries`: everything the page shows
- `tailor-cv/src/ui/launch.ts` — `vacancyUrls`, `prepareLaunch`, `terminalStart`, `openTerminal`: opens Claude Code
- `tailor-cv/src/ui/public/{index.html,page.js,dom.js,style.css}`, `tailor-cv/src/ui/ui.test.ts`
- `vacancy-reader/src/ui/{server,router,runs,files,host,respond,options}.ts`, `public/`, tests, `fixtures.ts`
- `tailor-cv/src/storage/index.ts` — `createGroup`, `deleteGroup`, `addVacancy`, `addToGroup`, `removeFromGroup`, `listGroups`, `readGroup`
- `vacancy-search/src/run/index.ts` — `saveFilters`, `getFilters`, `planSearch`, `startSearch(context, groupId, { only, maxCostUsd, full, leaveUnfinished })`, `continueSearch`, `viewOf`, types `RunView`, `SourceResult`, `PlannedSource`
- `vacancy-search/src/storage/index.ts` — `openStore`, `listGroupFound`, `getFoundVacancy`, `setMark`, `removeGroup`, `listRuns`, run work
- `vacancy-search/src/contract/index.ts` — `toVacancyContract(found)`, `validateFilters`
- `vacancy-search/src/cli.ts`, `src/commands/search-run.ts` — the way a search is started today; `node --import tsx src/cli.ts search:run <group> --source <name> --max-cost <usd> --json`
- `vacancy-search/README.md` — "For a program": following a search, uncertain start, interrupted after 30 s of silence

## Patterns to follow

- Browser code: plain HTML, CSS and JS with JSDoc types checked by `tsc`, no build step (ADR 18); `dom.js` of both modules
- Module set-up — like `vacancy-search/`
- ADR — template `.claude/templates/sdd/adr.md`, examples 60, 75 and 76 in `specs/decisions/`

## Conventions

- As in `specs/features/75-vacancy-search-contracts/context.md` ("Conventions"); keys only in `.env` of the module that uses them (`vacancy-search/.env`), read by the process of the search, never sent to the page.
- A module is installed by itself (`npm ci`); Node resolves the packages of an imported file from the folder of its own module, so all modules must be installed for `app/`. A missing installation needs a clear message.
- Everything from sources, pages and files is untrusted: text only (`textContent`), links only http and https.
- `node:sqlite` is synchronous: keep the work per poll small; the page polls every two seconds.
- Tests: temporary data folders, fake sources, invented companies, seconds. Never `data/` of the repository, never Apify, never open `.env`.

## Gaps found during implementation
