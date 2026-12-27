# Vacancy search: a found list before the group, SQLite next to the files of `data/`

Status: accepted
Date: 2026-12-27
Issue: Contracts for vacancy search (#75)
Affects: the collection module (#76), the single user interface (#77), ranking (#78), look-alike search (#79), the fields for location and salary in the vacancy contract (#39); `vacancy-search`, `vacancy-reader` (contract), `tailor-cv`

## Context

So far every vacancy came from a URL the candidate gave, and searching was out of scope. The vacancy search epic (#74) brings it in: the agent collects vacancies from job sources and the candidate picks from them. A search returns many records that are filtered, deduplicated and marked, which files per object do not handle well. The ADR on vacancy groups and the writer pipeline (#34) keeps vacancies, groups and CVs as files and lets only the candidate form a group. The vacancy contract (ADR of the vacancy output contract, #8) had no way to say that a text came from the interface of a job source.

The owner agreed to the approach in [a comment on the contracts task (#75)](https://github.com/Beefeater84/tailor-cv-to-job-description/issues/75#issuecomment-8119123540).

## Decision

### The group is the entry point, a found list comes first

- A search belongs to a group. The group has its sources: filters the candidate set, or filters derived from example vacancies.
- Collected vacancies do not go into the group. They go into its found list, each with a mark: `new`, `hidden` or `taken`.
- The candidate forms the group, as the ADR on vacancy groups (#34) says: a vacancy gets into it only when the candidate takes it.
- `group.json` stays the only truth about what is in a group. The mark `taken` only points to it, with the id the vacancy got in `data/vacancies/`.

### SQLite for what is numerous, files for the rest

- Filters, group sources, search runs, found vacancies and marks are numerous and searched. They are in `data/search.sqlite`.
- The profile, the vacancies, the groups and the CVs stay files in `data/`.
- SQLite is used through `node:sqlite`, which is experimental in Node 24. Only `vacancy-search/src/storage/` knows SQL and the SQLite library. If `node:sqlite` has to be replaced, `better-sqlite3` is the replacement, and only that folder changes.

### Found vacancies

- One role in several cities is one vacancy with several postings. Its id is made from the company and the title.
- **Limit:** company and title alone can join two different openings of one company. The collection module (#76) must compare the texts before it gives two postings one id. For another opening, `foundVacancyId` takes a third value, for example the source and the id of its first posting, and gives an id of its own.
- The text of a vacancy is the one seen last. The vacancy names the posting that gave this text, and `vacancy.json` gets the URL of that posting, so the URL always shows the text the CV is written for. The URL can therefore change while the vacancy is in the found list.
- A posting (source and id in the source) belongs to one vacancy and is never moved to another silently. When a source changes the title, for example, saving fails with `posting_taken` and the caller decides.
- There are no fields for the names or e-mail addresses of recruiters. The text of the vacancy is kept as the source gives it.

### Search runs and cost

- Every request to a source is a run: its filters, where each of them is applied, its state, counts and cost.
- A paid source has a maximum cost that is known before the start. The run records it, and then the actual cost.
- Runs are kept after their group is removed, because they record the cost.

### Version 1.1 of the vacancy contract

- Version 1.1 adds `extracted_by: api`: the text came from the interface of a job source, not from a page. `api` with version 1.0 is invalid.
- The writer accepts `api` and does not ask the candidate to confirm the extraction, as no model read the text.
- The vacancy reader keeps writing 1.0. It never writes `api`, and the hash of a stored vacancy covers `schema_version`, so a new version would make the analyses of stored vacancies stale.

### Module

- The search is a module of its own, `vacancy-search/`, with its contracts in `vacancy-search/contract/`. It imports no code from other modules.

## Consequences

- Searching for vacancies is in scope. Applying to them and contacting employers stay out of scope.
- The project has a database. Its tables change only by a new numbered migration step, which runs without foreign keys and is checked for broken references at the end, and a database of a newer version is refused.
- The collection module (#76) writes found vacancies and runs through the storage, saves the results of a run together with their place in the group in one step, turns the text of a source into Markdown, and decides what to do on `posting_taken`.
- The single user interface (#77) reads the found list, changes marks, and removes the search data of a group together with the group.
- Ranking (#78) and look-alike search (#79) work on the same found vacancies, filters and group sources.
- Location and salary are kept on the found vacancy but do not reach `vacancy.json`; their place in the vacancy contract is left to the fields for location and salary (#39).
