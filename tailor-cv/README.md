# tailor-cv

The writer stage of the pipeline (epic "Tailored CV and cover letter writer" (#4)): it takes a group of one or more vacancies from the vacancy reader and the candidate profile, and writes a CV tailored to the group. The cover letter is optional. The module holds the files of this epic.

- **Sources** (available now): recruiter and career materials the writing rules are based on. See [`sources/README.md`](sources/README.md).
- **Writing rules** (in progress): how the agent tailors the CV and the cover letter to a vacancy, built from the sources and grouped by section of the tailored CV. Every rule names the sources it comes from. See [`rules/README.md`](rules/README.md).
- **Vacancy data** (available now): what the writing rules need from the vacancy and what the vacancy analysis derives. See [`vacancy-data.md`](vacancy-data.md).
- **Profile data** (available now): what the writing rules need from the candidate profile, block by block, and what is computed from it. See [`profile-data.md`](profile-data.md).
- **Profile contract** (available now): the candidate profile as one versioned JSON file, with its schema, an invented example and the validator (`validateProfile`). See [`contract/README.md`](contract/README.md).
- **Writer contracts** (available now): the files between the steps of the writer: vacancy analysis, group, merged requirements, match, confirmation and the tailored CV, each with a schema and a validator, and an invented group as an example. See [`contract/writer.md`](contract/writer.md).
- **Storage** (available now): vacancies, groups and results in `data/`, see [Vacancy groups](#vacancy-groups).
- **CV reader** (available now for the index CV): reads a source CV into the candidate profile and a coverage report. See [CV reader](#cv-reader). Reading an uploaded PDF is "CV reader for an uploaded PDF" (#32).
- **Style** (in progress): rules for how a text sounds, used by the humanizer to remove the signs of AI writing. Independent of the CV, to be moved out and reused in other projects. See [`style/README.md`](style/README.md). Research: "best practices for a tailored CV and cover letter, and the data they need" (#29).

The module name `tailor-cv/` answers the module name question of the writer design (#34).

## Code

| Folder | Holds |
|---|---|
| `src/contract/` | The profile contract; `writer/` has the contracts of the writer's files. No file access. |
| `src/storage/` | `data/`: ids, atomic writes, hashes and staleness, vacancies, groups, results. Import it from `src/storage/index.ts`. |
| `src/cv-reader/` | The CV reader. |
| `src/commands/`, `src/cli.ts` | The command line, one file per command. |

No code calls an LLM: the connected agent runs the LLM steps, the code checks and saves what it gives. The checks of the module are listed in `specs/tech-stack.md`.

## Vacancy groups

The candidate collects similar vacancies into a group, and the group gets one tailored CV. The design is in `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; the files are described in [`contract/writer.md`](contract/writer.md).

Everything is in `data/` at the root of the repository (gitignored: it holds personal data). Another folder: `--data <dir>` with any command, or the variable `TAILOR_CV_DATA`. `cv:read` writes to `profile/` in it, unless `--out` names a directory. To look around without data of your own, use the example: `npm run group:status -- senior-frontend-shops --data contract/examples/data`.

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
| `group:delete <group-id> [--with-cv]` | Deletes the group and its results, never its vacancies. `--with-cv` is needed when it has a CV or a history. |
| `group:add` / `group:remove <group-id> <vacancy-id>...` | Changes the vacancies of a group. |
| `group:status <group-id>` | Which results are missing, current or stale and why; the merged requirements with counts. |
| `group:questions <group-id>` | JSON with everything the candidate must still answer. |
| `group:confirm <group-id> [<answers.json>] [--rest]` | Saves the candidate's answers about the group. |
| `group:asked <group-id> <questions.json>` | Records the questions about the profile the candidate was asked, also the skipped ones. |
| `step:inputs <analysis\|requirements\|match\|cv> <id>` | Prints the inputs of a step with their hashes. |
| `analysis:save <vacancy-id> <draft.json>` | Checks and saves an analysis. |
| `requirements:save <group-id> <draft.json>` | Checks a merge, counts and saves it. |
| `requirements:refresh <group-id>` | Counts the saved merge again, without a model, after a removed vacancy or a corrected analysis. |
| `match:save <group-id> <draft.json> [--after-answers]` | Checks and saves a match. |
| `cv:save <group-id> <draft.json> [--revision]` | Checks and saves a CV; the previous one goes to `history/`. |

The four `save` commands also take `--inputs <file>` (the output of `step:inputs` from before the step ran: a change since then is an error) and `--usage <file>` (`{ agent, model, input_tokens, output_tokens }`).

A command that fails prints every violation and exits with 1; wrong arguments exit with 2.

## CV reader

Reads an index CV, the `llms-full.txt` of the [`index-cv`](https://github.com/Beefeater84/index-cv/blob/HEAD/docs/spec.md) repository, into the candidate profile. It is plain code with no LLM: the same file gives the same profile, except for the time it was read.

```bash
cd tailor-cv && npm ci
npm run cv:read -- https://cv.tony-m.dev/llms-full.txt
npm run cv:read -- <url-or-path> --out <dir>
```

It writes two files to `data/profile/` in the root of the repository, the place of the profile for the whole pipeline (ADR `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; personal data, ignored by git). `--out` writes them to another directory, for example to compare two sources:

- `profile.json`: the profile, checked with `validateProfile` before it is written. See [`contract/README.md`](contract/README.md).
- `coverage.json`: the coverage report, below.

An existing `profile.json` may hold the candidate's own answers, so the command stops with exit code 1 unless you add `--force`, which replaces the file. The command does not merge.

### Coverage report

The type and the builder (`buildCoverage`, `src/cv-reader/coverage.ts`) do not depend on the kind of source.

| Key | Holds |
| --- | --- |
| `reader` | Name and version of the reader. |
| `source` | The source as in `meta.sources`, the date it gives for itself (`source_updated`), `characters`, and `estimated_tokens` with `estimated_tokens_method`. The size is an estimate, characters / 4: no tokenizer is used, and another language or model gives another number. |
| `blocks` | One entry for each block P-01 to P-11: `status`, `extracted_by` (`rule` or `llm`; `null` when missing), the number of `units` and the `gaps` (field, units without a value, all units). |
| `unmapped` | Text of the source that is not in the profile, with the place, the reason and the block it would belong to. |
| `warnings` | What did not follow the format. The command prints them too. |

`found`: every field the agent would ask about has a value. `partial`: there are facts, but a field is empty or text for this block is in `unmapped`. `missing`: no facts.

### How the index CV maps to the profile

| In the index CV | In the profile |
| --- | --- |
| Heading: name | `person.name` |
| Heading: role | `unmapped`: it is a self-description, not the title of a job. `person.title` and `level` come from the most recent job; the level is only a word the title starts with, and only when it is clearly a level. |
| Contact line | `search.current_city`, `search.work_formats`, `contacts` (a `tel:` link is the phone). A second contact of the same kind: `unmapped`. |
| Summary | `unmapped`: the profile does not store it. The roles the candidate looks for may be there, so the agent asks. |
| FAQ | The question about relocation: `search.relocation`. Other answers: `unmapped`. |
| Skill with evidence | `skills`: evidence is the ids of the projects. Category, aliases, years and the explanation of each project have no field, so they are in `origin.quote`. |
| Project section | A project inside a job. Sections with the same company are one job. |
| Project section with "(pet project)" or a similar mark in the company, a URL as the company, or the team "Solo project" | `projects`, outside jobs (`own`, `open_source`, `study`) |
| Role | A role of the job with the period of the project. "A (Core, 2022 — 2024), then B (Reports, 2024 — present)" gives two roles, also without "then". Dates that cannot be split leave the line as one role, with a warning. |
| Main result | An achievement of a job project; `result` of a project outside jobs |
| Results | One achievement for each list item and paragraph. Lead-in lines ("Launched in May. So far:") and texts named as lessons ("What I learned", "Lesson learned") go to `context`. |
| What I did well | One achievement for each subsection (heading: `result`, text: `how`), or for each list item when there are none |
| What I did, Responsibilities | In a job with one role on the page: list items are `duties`, other text is `context`. Otherwise all of it is `context`. |
| Context, Team, any other section | `context` |

What the reader does not do:

- It does not choose which number in a result is the measure, and does not judge whether a line under "Results" is an achievement. **Achievements from an index CV are candidates**: code cannot tell a status note with no label ("The templates are now archived") from a result, so the matching and writing steps must judge each one before they use it. `number`, `number_context` and `measure` are always `null`; `contribution` is `own` only for a solo project.
- It does not propose an industry, a market type or a role description. The agent asks the candidate.
- A job with no readable company, role or period is not in the profile, because the contract needs all three: its text is in `unmapped` with a warning.
- The format has no languages, education or hobbies: these blocks are `missing`.
