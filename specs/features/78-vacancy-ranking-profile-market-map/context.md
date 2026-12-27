# Context: #78

## Code map
- `tailor-cv/src/agent-step/index.ts`: `prepareStep(step, {dir, inputs, meta, preparedAt})`, `acceptStep(step, dir)`, `StepRejectedError(violations)`; saves nothing. Not a writer step: see `tailor-cv/src/cv-reader/pdf-cv/index.ts`.
- `tailor-cv/src/writer/match.ts`: pattern of a step; `writer/prompts/match.md`: pattern of a prompt.
- `tailor-cv/src/profile/view.ts` `wholeProfile`, `selectProfile`; `profile/computed.ts` `computeFacts` (`total_years`); `profile/changes.ts:136` `isBacked(skill, profile)`; `contract/units.ts` `profileUnits(profile)`: all references. `src/profile/` has no `index.ts`.
- `tailor-cv/src/contract/types.ts`: `CandidateProfile`, `Skill`, `Search` (free-text locations, relocation), `Language`. No right to work.
- `tailor-cv/src/groups/launch.ts`: `prepareLaunch`, `terminalStart`, `openTerminal`; fixed task text.
- `vacancy-search/src/contract/types.ts`: `FoundVacancy`, `FoundMark`. `src/storage/migrations.ts`: five steps, version 5. `src/storage/groups.ts` `removeGroup`: deletes per table by hand, add new tables there. `src/run/group.ts` `openGroup`: call before reading search data. `src/run/found.ts` `listFound`, `listMarks`, `getFound`: marks to trust.
- `app/src/found.ts` `foundEntries`, `foundDetails`; `app/src/search.ts` `searchRoutes`, `searchView` (`found.version` is built from marks and runs only, so a new assessment or profile must change it); `app/src/public/found-view.js` `chooseFound`, `factsOf`; `found-list.js` `showFound`, `draw`, `updateRow`; `groups.js` `requirementItem`, `STEPS`, `MATCH`.

## Reuse
- `hasTerm(text, term)` in `tailor-cv/src/contract/writer/text.ts` ("C" also matches in "C++"); `namesSkill`, `inList`, `isNegated` in `cv-reader/pdf-cv/backing.ts:210`: rules for skills that are ordinary words. `vacancy-search/` cannot import them: take the idea.
- `vacancy-search`: `titleMatcher`, `countriesIn`, `locationCountries`, `languageCode`, `languageName`, `languageKey`.

## Conventions
- Contracts: every key present, `null` means no value, never an empty list or string; write strictly, read any `1.x`.
- A released migration never changes: add the next one. Only `vacancy-search/src/storage/` knows SQL.
- Text of others goes only into input files marked untrusted. Quotes are compared word for word, whitespace apart. Tokens not reported are `null`.
- Stale results are shown as stale, never deleted silently.
- Browser files need an `asset(...)` route; no inline script or style. Words of the page: plain English without ids or commands. Rows do not move while somebody works in the list (`isInUse`, `seen`).
- Imports with `.ts`, `import type`, other modules only through `index.ts` and only from `app/`.
- Tests: offline, temporary folders, invented data.

## Limits of ADRs
- 34: "The module code calls no LLM API"; "A count is never written by a model"; "A gap is reported and never filled with invented experience"; the agent never changes a group on its own.
- 60: Claude Code opens in a visible terminal; the command line holds only fixed words, the group id and a file name.
- 75, 76: "Missing data never drops a vacancy"; found vacancies do not go into the group by themselves.
- 77: search data belongs to the group id and its `created_at`.
