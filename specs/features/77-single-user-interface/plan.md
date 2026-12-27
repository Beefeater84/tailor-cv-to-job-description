# Plan: #77 Single user interface

Issue: #77 · Approach: https://github.com/Beefeater84/tailor-cv-to-job-description/issues/77#issuecomment-8120720494
Delivery: -
Later: -

## Group 1: Module `app/` with both pages

- Task: #77
- Goal: one local server shows the groups and the runs of the reader; nothing is lost on the way.
- Files: `app/` (create), `tailor-cv/src/ui/`, `vacancy-reader/src/ui/` and their commands `ui` (remove), entry points that `app/` needs in the modules (create)
- Behaviour:
  - `npm run ui` in `app/` serves the groups at `/` and the runs at `/runs`, with one navigation and one style.
  - The page of a group has its own address, so it can be reloaded and linked.
  - `app/` uses the modules only through their entry points (`index.ts` of a folder). No module imports `app/` or another module.
  - All security rules of ADR 18 and ADR 60 stay: 127.0.0.1, `Host`, `Origin`, JSON only, content policy, files of runs as plain text, keys taken out of the environment of Claude Code.
  - `npm run ui` in the old modules says where the page is now.
- Reuse: both existing servers with their tests
- Done when: the moved tests pass; both pages work in the browser as before.
- Complexity: complex

## Group 2: Search on the server

- Task: #77
- Goal: the page can set filters, know the cost, start and follow a search, and take vacancies.
- Files: `app/src/` (change), `vacancy-search/src/run/` (change if a function is missing)
- Behaviour:
  - Filters of a group: read and save. The maximum cost per source, on request, not on every poll. Start with chosen sources; a paid one needs the accepted sum, and the server refuses when the current maximum is higher.
  - The search runs as a separate process that outlives the server. No key and no text of the user on a command line. A search that cannot start leaves a message.
  - Runs of the group with state, counts, cost and warnings; continue an interrupted run.
  - Found vacancies by mark, without texts; one vacancy with its text on request; hide and show again.
  - Take: the vacancy is stored, added to the group, marked with its id. Taking twice, a crash in between and several at once do no harm. Removing it from the group brings it back to the found list as new.
  - Delete a group: only after the user typed or confirmed its name; the search data goes too, the runs stay as the record of the cost. A new group with the same id starts with an empty found list.
- Done when: tests over HTTP cover each point with fake sources and temporary folders.
- Complexity: complex

## Group 3: Search on the page

- Task: #77
- Goal: a person who does not know the program can find vacancies and fill a group.
- Files: `app/src/public/` (change)
- Behaviour:
  - Filters as a form with understandable fields: titles, words to leave out, countries by name, work format, company size, experience, language, age of the posting, companies to leave out, no agencies, limit. Rarely used ones are folded.
  - Sources with their price: free ones start with one button; the paid one has a button with the sum on it. What a source cannot filter is said in words.
  - Progress and result of a search without a reload; what failed and what to do.
  - The found list: title, company, place, format, salary, date, link to the original, the text on demand; take, hide, show hidden; search in the list and sort. It stays usable with 500 vacancies.
  - A hint after 5 vacancies in the group that a CV works best for 3 to 5 similar ones; no block.
  - Keyboard, screen reader, narrow screen, light and dark theme, as on the present page. A poll does not take the focus or the typed text.
- Done when: the whole way (create a group, filters, search, take, open Claude Code) works in the browser.
- Complexity: complex

## Group 4: Decision and documentation

- Task: #77
- Goal: people and agents find the new place.
- Files: `specs/decisions/77-one-app-module.md` (create), `app/README.md` (create), READMEs of the modules, `README.md`, `README.ru.md`, `specs/{mission,tech-stack,AGENT}.md`, `.claude/skills/tailor-cv/SKILL.md` if it names the page (change)
- Done when: no document names an old page as the place to go.
- Complexity: normal
