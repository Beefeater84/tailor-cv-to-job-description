# One user interface: the module `app/`, the only one that uses the code of other modules

Status: accepted
Date: 2026-12-27
Issue: Single user interface (#77)
Affects: ranking (#78), look-alike search (#79); `app`, `tailor-cv`, `vacancy-reader`, `vacancy-search`

## Context

The vacancy reader had a page for its runs (ADR `18-runs-page-local-server.md`), the writer had a page for the vacancy groups (ADR `60-groups-page-and-start-of-the-agent.md`), and the vacancy search had only commands. A person who does not know the program had to start two servers and type commands to fill a group. A page for the search needs groups, found vacancies and searches together, so it needs code of more than one module. ADR `34-vacancy-groups-and-writer-pipeline.md` says that modules import no code from each other.

## Decision

### One module for the user interface

- All pages are in the module `app/`, one local server started by `npm run ui`, on one port, 4781. It shows the vacancy groups with their search and found list, and the runs of the vacancy reader. The other modules have no page of their own.
- `app/` is the only module that may import code of other modules, and only through their entry points (the `index.ts` of a folder). No module imports `app/`, and the other modules still import no code from each other. This refines ADR 34.
- The places named in ADR 18 and ADR 60 move to `app/`. Their security rules stay: 127.0.0.1, the check of `Host`, and of `Origin` and the content type on every change, the content policy, files of runs as plain text, only safe characters on a command line, and the API keys taken out of the environment of Claude Code.
- The pages of the runs still only read.

### The search from the page

- A search runs as a separate process of the command line of `vacancy-search`. It goes on when the server ends. The page follows it through the database.
- Its command line holds fixed words, ids and numbers. The data folder goes through the environment.
- `app/` reads no `.env`. The search process reads the key of the paid source itself, and the page never gets it.
- A paid source starts only with a sum that the user has accepted. The page shows the maximum cost, and the server passes on exactly the accepted sum. The search compares it with the price at its start, and does not start when the price is higher.

### Taking and deleting

- Taking a found vacancy stores it, marks it and adds it to the group. The mark `taken` counts only while `group.json` has the vacancy, so after a removal or a crash it is `new` again.
- A group can be deleted on the page, after its name is typed. Its files and its search data go. Its search runs stay with their cost: they are the record of what was spent. The vacancies that were taken stay among the saved ones.

## Consequences

- A page or a button for ranking (#78) and look-alike search (#79) goes into `app/`. A module offers what `app/` needs through an entry point.
- `app/` needs the packages of `tailor-cv`, `vacancy-reader` and `vacancy-search`: `npm ci` in each of them. It says which one is missing.
- A change of an entry point can break `app/`, so its checks run after such a change.
- Deleting a group is no longer only a command, as ADR 60 had it. The command `group:delete` of `tailor-cv` removes the files only. The search data under its id stays until a group with this id is created or deleted on the page.
