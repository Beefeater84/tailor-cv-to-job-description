# Vacancy search

This module is the base for searching vacancies: the data formats of a search and the place where its results are kept.

**Collecting vacancies is not available yet.** No job source is connected, and there is no command to run a search. That comes with the collection module (#76).

## How a search works

1. A group of vacancies gets sources: filters that the candidate set, or filters derived from example vacancies.
2. A search run asks one job source with these filters. It records what was asked, what came back and what it cost.
3. The results go to the found list of the group, not into the group. Each one has a mark: `new`, `hidden` or `taken`.
4. The candidate takes the vacancies they want. Only then is a vacancy added to the group and written to `data/vacancies/`.

The same role in several cities is one found vacancy with several postings.

## What is here

| Folder | Content |
| --- | --- |
| [`contract/`](contract/README.md) | The data formats: JSON Schemas and examples |
| `src/contract/` | Types, validators, the id of a found vacancy, and the conversion to `vacancy.json` |
| `src/storage/` | The SQLite database |

## Storage

Search data is in `data/search.sqlite`, at the root of the repository. `data/` is personal data and is not committed. Set `TAILOR_CV_DATA` to use another folder.

- The database keeps group sources with their filters, search runs, found vacancies and marks.
- The profile, the vacancies, the groups and the CVs stay files in `data/`. What is in a group is said only by its `group.json`.
- Only `src/storage/` uses SQL. Other code calls the functions of `src/storage/index.ts`.
- The database is created and updated when it is opened. A database made by a newer version of the program is not changed.
- A posting belongs to one found vacancy. Saving it under another one fails with `posting_taken`.
- `saveFoundToGroup` saves the results of a search and adds them to the found list of a group in one step, all or none.
- Removing the search data of a group keeps its runs, because they record the cost.

SQLite comes from `node:sqlite`, which is built into Node 24 and still experimental there.

Why it is made this way: [`../specs/decisions/75-vacancy-search-storage-and-contracts.md`](../specs/decisions/75-vacancy-search-storage-and-contracts.md).

## Checks

Node 24 or later. From this folder:

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

The tests work offline, in temporary folders, with invented companies.
