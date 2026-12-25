# tailor-cv

The writer stage of the pipeline (epic "Tailored CV and cover letter writer" (#4)): it takes a group of one or more vacancies from the vacancy reader and the candidate profile, and writes a CV tailored to the group. The cover letter is optional. The module holds the files of this epic.

- **Sources** (available now): recruiter and career materials the writing rules are based on. See [`sources/README.md`](sources/README.md).
- **Writing rules** (in progress): how the agent tailors the CV and the cover letter to a vacancy, built from the sources and grouped by section of the tailored CV. Every rule names the sources it comes from. See [`rules/README.md`](rules/README.md).
- **Vacancy data** (available now): what the writing rules need from the vacancy and what the vacancy analysis derives. See [`vacancy-data.md`](vacancy-data.md).
- **Profile data** (available now): what the writing rules need from the candidate profile, block by block, and what is computed from it. See [`profile-data.md`](profile-data.md).
- **Profile contract** (available now): the candidate profile as one versioned JSON file, with its schema, an invented example and the validator (`validateProfile`). See [`contract/README.md`](contract/README.md).
- **Writer contracts** (available now): the files between the steps of the writer: vacancy analysis, group, merged requirements, match, confirmation and the tailored CV, each with a schema and a validator, and an invented group as an example. See [`contract/writer.md`](contract/writer.md).
- **Storage** (available now): vacancies, groups and results in `data/`, see [Vacancy groups](#vacancy-groups).
- **Style** (in progress): rules for how a text sounds, used by the humanizer to remove the signs of AI writing. Independent of the CV, to be moved out and reused in other projects. See [`style/README.md`](style/README.md). Research: "best practices for a tailored CV and cover letter, and the data they need" (#29).

The module name `tailor-cv/` answers the module name question of the writer design (#34).

## Code

| Folder | Holds |
|---|---|
| `src/contract/` | The profile contract; `writer/` has the contracts of the writer's files. No file access. |
| `src/storage/` | `data/`: ids, atomic writes, hashes and staleness, vacancies, groups, results. Import it from `src/storage/index.ts`. |
| `src/commands/`, `src/cli.ts` | The CLI, a thin layer over the storage. |

No code calls an LLM: the connected agent runs the LLM steps, the code checks and saves what it gives. The checks of the module are listed in `specs/tech-stack.md`.

## Vacancy groups

The candidate collects similar vacancies into a group, and the group gets one tailored CV. The design is in `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; the files are described in [`contract/writer.md`](contract/writer.md).

Everything is in `data/` at the root of the repository (gitignored: it holds personal data). Another folder: `--data <dir>` with any command, or the variable `TAILOR_CV_DATA`. To look around without data of your own, use the example: `npm run group:status -- senior-frontend-shops --data contract/examples/data`.

```bash
npm run vacancy:add -- ../vacancy-reader/runs/<job-id>/vacancy.json   # prints the vacancy id
npm run group:create -- "Senior Frontend, shops"                      # prints the group id
npm run group:add -- <group-id> <vacancy-id>...
npm run group:status -- <group-id>
```

| Command | Does |
|---|---|
| `vacancy:add <vacancy.json> [<group-id>]` | Copies a vacancy into `data/`. The same `source_url` with other content replaces the copy. |
| `vacancy:list` | Lists the saved vacancies. |
| `vacancy:answer <vacancy-id> [<answers.json>] [--rest]` | Saves the candidate's answers about a vacancy. |
| `group:create <name>`, `group:rename <group-id> <name>`, `group:list` | The id is made once and stays after a rename. |
| `group:delete <group-id> [--with-cv]` | Deletes the group and its results, never its vacancies. |
| `group:add` / `group:remove <group-id> <vacancy-id>...` | Changes the vacancies of a group. |
| `group:status <group-id>` | Which results are missing, current or stale and why; the merged requirements with counts. |
| `group:questions <group-id>` | JSON with everything the candidate must still answer. |
| `group:confirm <group-id> [<answers.json>] [--rest]` | Saves the candidate's answers about the group. |
| `analysis:save <vacancy-id> <draft.json>` | Checks and saves an analysis. |
| `requirements:save <group-id> <draft.json>` | Checks a merge, counts and saves it. |
| `requirements:refresh <group-id>` | Counts the saved merge again, without a model, after a removed vacancy or a corrected analysis. |
| `match:save <group-id> <draft.json> [--after-answers]` | Checks and saves a match. |
| `cv:save <group-id> <draft.json> [--revision]` | Checks and saves a CV; the previous one goes to `history/`. |

A command that fails prints every violation and exits with 1; wrong arguments exit with 2.
