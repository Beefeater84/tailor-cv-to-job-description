# Plan: #76 Vacancy search module: collection

Issue: #76 · Approach: https://github.com/Beefeater84/tailor-cv-to-job-description/issues/76#issuecomment-8119593477
Delivery: -
Later: -

## Group 1: Shared part of collection

- Task: #76
- Goal: everything that does not depend on the source: the interface of a source, filters applied by code, countries, Markdown, duplicates.
- Files: `vacancy-search/src/collect/` (create), `vacancy-search/contract/run.schema.json` and `src/contract/` (change), `package.json` (change)
- Behaviour:
  - A source says which filters it applies itself, which it cannot, what a run costs at most, and gives postings one by one or in pages. It knows nothing about the database.
  - The filters left to code are applied to every posting. A missing value never drops a posting; a known value outside the filter does. Titles match by whole words, any case; include terms are alternatives.
  - Country from the text of a location: names and codes of countries, large technology cities, US states, regions (`Europe`, `EU`, `EMEA`, `Global`, `Worldwide`). A region that contains a wanted country passes. A text that is not recognised stays unknown.
  - HTML becomes Markdown with headings and lists; plain text keeps its paragraphs and lists. The result is never empty for a non-empty input.
  - Duplicates: the same company and title are one vacancy when the texts are at least 70% alike by words; otherwise the posting is another opening with its own stable id. A posting that is already stored goes to the vacancy that owns it, also when its title has changed. The order in which postings arrive does not change the ids of stored vacancies.
  - The run contract gets `source_run_id`: the id of the run at the source, or `null`.
- Done when: tests cover each rule, with invented texts for alike and different openings.
- Complexity: complex

## Group 2: Apify source

- Task: #76
- Goal: collection through the actor `fantastic-jobs/advanced-linkedin-job-search-api`.
- Files: `vacancy-search/src/sources/apify/` (create), `vacancy-search/src/env.ts` (create), `vacancy-search/.env.example`, `vacancy-search/.gitignore` (create or change), `vacancy-reader/.env.example` (change)
- Behaviour:
  - The maximum cost comes from the current price of the actor and the limit, before the start. It is passed to Apify as the hard limit of the run. A run whose maximum is above the rest of the monthly budget does not start.
  - The filters go to the actor as far as it supports them; the rest is applied by code. Agencies and work formats go to the source.
  - When the same group already had a succeeded run with the same filters that was not cut by the limit, only postings since that run (with a day of overlap) are asked for; it can be switched off.
  - The id of the run at Apify is stored before waiting. An interrupted run can be continued: the results are read without a new paid run.
  - Every record is checked. A record that cannot be used is skipped and counted, it does not fail the run.
  - No names, titles, addresses or links of recruiters are kept.
  - The token is read from `vacancy-search/.env`, sent only in a header to `api.apify.com`, and never appears in an error or a log.
- Done when: tests run against a local fake of the Apify API with invented answers; no paid call in tests.
- Complexity: complex

## Group 3: Public job boards

- Task: #76
- Goal: collection from the public APIs of Ashby, Greenhouse and Lever, free of charge.
- Files: `vacancy-search/src/sources/boards/` (create), a list of company boards in the module (create)
- Behaviour:
  - The list says the system and the name of the board for each company. The file `data/search-boards.json`, when it exists, adds boards or switches some off.
  - A board that does not answer is reported and does not stop the others. A few boards are asked at once, with a time limit and a limit on the size of an answer.
  - Titles are checked before the text is converted, because one board can hold thousands of postings.
- Done when: tests run against a local fake server with invented answers of the three systems; one real run is done by hand.
- Complexity: normal

## Group 4: Runs and commands

- Task: #76
- Goal: an agent, a person and later the user interface can start and follow a search.
- Files: `vacancy-search/src/run/`, `vacancy-search/src/commands/`, `vacancy-search/src/cli.ts` (create), READMEs and `specs/` docs (change), `specs/decisions/76-collection-sources-cost-and-duplicates.md` (create)
- Behaviour:
  - Commands: save the filters of a group; show the maximum cost per source; run one or all sources of a group; continue an interrupted run; list runs; list found vacancies with marks; change a mark; write a found vacancy as `vacancy.json`.
  - A search needs an existing group (`data/groups/<id>/group.json`).
  - The state and the counts of a run are in the database while it runs, so another process can show them. A run whose process has died is shown as interrupted, not as running.
  - A source that fails does not lose the results of the others; the exit code shows the failure.
  - A paid run started by command says its maximum cost and needs an explicit flag.
- Done when: tests cover the commands with fake sources; a real search by filters stores vacancies from both sources, and the second one adds only new ones.
- Complexity: complex
