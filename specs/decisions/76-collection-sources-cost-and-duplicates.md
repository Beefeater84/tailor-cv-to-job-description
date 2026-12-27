# Collecting vacancies: free job boards and paid LinkedIn results, consent before any cost, duplicates by text

Status: accepted
Date: 2026-12-27
Issue: Vacancy search module: collection (#76)
Affects: the single user interface (#77), ranking (#78), look-alike search (#79); `vacancy-search`

## Context

The ADR on the storage and the contracts of the vacancy search (#75) defined filters, runs and found vacancies, and left open where vacancies come from, what a search may cost, and when two postings are one vacancy. A trial on real data showed that a paid LinkedIn source finds many roles but repeats them: 300 records gave 169 different roles. It also showed that sources give incomplete and sometimes wrong data.

The owner agreed to the approach in [a comment on the collection task (#76)](https://github.com/Beefeater84/tailor-cv-to-job-description/issues/76#issuecomment-8119593477).

## Decision

### Sources

- **LinkedIn** (`linkedin`) through the Apify actor `fantastic-jobs/advanced-linkedin-job-search-api`. It is paid.
- **Public job boards** of companies in Ashby, Greenhouse and Lever. They are free and need no key.
- The boards are three sources (`ashby`, `greenhouse`, `lever`), not one. The ids of postings are unique only within a system, and a system that fails does not stop the others.
- The list of companies is configuration: `boards.json` in the module, changed by the optional file `data/search-boards.json`.
- All sources have one interface. A source knows nothing about the database or the group. A new source is a new implementation of this interface.

### Filters

| Source | Applied by the source | Applied by code |
| --- | --- | --- |
| `linkedin` | work format, no agencies; the limit from 10 to 5000 | the rest: the source gets these filters too, but applies them roughly, so code checks them again |
| `ashby`, `greenhouse`, `lever` | none | all filters the system gives data for |

- Each run records where each filter was applied, and which ones could not be applied.
- **Missing data never drops a vacancy.** Only a known value outside the filter does. The candidate can hide a vacancy, but cannot see one that was dropped.

### Duplicates

- Postings with the same company and title are one vacancy when their texts are at least 70% alike: the share of common words in the same order. In the trial, copies of one text gave 83% to 100%, and different openings with one title at most 55%.
- Otherwise the posting is another opening with an id of its own.
- A posting that is already stored stays with its vacancy, also when its title or text has changed.

### Paid runs

- The maximum cost is calculated before the start, from the current price of the actor and the limit. Apify gets it as the hard limit of the run.
- A run that does not fit into the rest of the monthly budget at Apify is not started.
- Consent is explicit: `--max-cost` names the most that all paid runs of a search may cost together. Without it only free sources are asked. The filters of a group are never consent.
- The id of the run at Apify is stored before the results are waited for. An interrupted run is continued with this id: its results are read, and nothing is paid again.
- A new paid run is refused while the last one of the group and source has results that were paid for and not read, or may have started without its id being stored. The user can override this.
- A repeat asks only for newer postings, with a day of overlap, when the last succeeded run of the group and source had the same filters and returned fewer postings than its limit. It can be switched off.
- The group must exist. This is checked again in the same step that stores the run, before anything is paid.

### Runs and processes

- The state and the counts are stored with every page, so any process can show them.
- A working process has a random id and writes a sign of life to the database every 5 seconds. After 30 seconds of silence its runs count as interrupted. Process ids are not used, because Windows gives them out again.
- A run is taken over in one step in the database, and a process that lost its run cannot store anything more in it. So two processes never work on one run.

### Data of recruiters

- Names, titles, addresses and links of recruiters are not asked for and not stored. The text of a vacancy is kept as the employer published it.

## Consequences

- The free sources cover only the companies in the list. Finding other companies needs the paid source or a longer list.
- Because missing data passes, the found list has vacancies that do not match every filter. Ranking (#78) has to deal with them.
- The single user interface (#77) starts and follows searches through the commands and their `--json` output. It must show the maximum cost and get consent before it passes `--max-cost`.
- After a process is killed, its runs are shown as running for up to 30 seconds.
- The price and the fields of the actor can change without notice. When the price cannot be read, no paid run is started.
- The threshold of 70% rests on one trial. When it joins or splits vacancies wrongly, it is one constant to change; stored vacancies are not joined or split afterwards.
