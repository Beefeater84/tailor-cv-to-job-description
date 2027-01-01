# tailor-cv

The writer stage of the pipeline (epic "Tailored CV and cover letter writer" (#4)): it takes a group of one or more vacancies from the vacancy reader and the candidate profile, and writes a CV tailored to the group. The cover letter is optional. The module holds the files of this epic.

- **Sources** (available now): recruiter and career materials the writing rules are based on. See [`sources/README.md`](sources/README.md).
- **Writing rules** (in progress): how the agent tailors the CV and the cover letter to a vacancy, built from the sources and grouped by section of the tailored CV. Every rule names the sources it comes from. See [`rules/README.md`](rules/README.md).
- **Vacancy data** (available now): what the writing rules need from the vacancy and what the vacancy analysis derives. See [`vacancy-data.md`](vacancy-data.md).
- **Profile data** (available now): what the writing rules need from the candidate profile, block by block, and what is computed from it. See [`profile-data.md`](profile-data.md).
- **Profile contract** (available now): the candidate profile as one versioned JSON file, with its schema, an invented example and the validator (`validateProfile`). See [`contract/README.md`](contract/README.md).
- **Writer contracts** (available now): the files between the steps of the writer: vacancy analysis, group, merged requirements, match, confirmation, the tailored CV and its report, each with a schema and a validator, and an invented group as an example. See [`contract/writer.md`](contract/writer.md).
- **Storage** (available now): vacancies, groups and results in `data/`, see [Vacancy groups](#vacancy-groups).
- **CV reader** (available now for the index CV and a PDF): reads a source CV into the candidate profile and a coverage report. See [CV reader](#cv-reader).
- **Agent step** (available now): the way the code hands a task to the connected agent and checks the result, for the PDF reader and the writer steps. See [`src/agent-step/README.md`](src/agent-step/README.md).
- **Writer steps** (available now): analysis, merge, match and writing of the CV, with one confirmation by the candidate between them. See [Writing a CV](#writing-a-cv).
- **Validator and humanizer** (available now): the check of the CV against the profile and the rules, with a score, and the edits that take out the signs of AI writing. See [Checking a CV](#checking-a-cv).
- **Groups page** (available now): the groups, their search, requirements and CVs in the browser. It is in the module `app/`, see [`app/README.md`](../app/README.md).
- **Profile from the chat** (available now): the candidate's answers and corrections go into the profile, with a history. See [Changing the profile](#changing-the-profile).
- **Style** (in progress): rules for how a text sounds, used by the humanizer to remove the signs of AI writing. Independent of the CV, to be moved out and reused in other projects. See [`style/README.md`](style/README.md). Research: "best practices for a tailored CV and cover letter, and the data they need" (#29).

The module name `tailor-cv/` answers the module name question of the writer design (#34).

## Code

| Folder | Holds |
|---|---|
| `src/contract/` | The profile contract; `writer/` has the contracts of the writer's files. No file access. |
| `src/storage/` | `data/`: ids, atomic writes, hashes and staleness, vacancies, groups, results. Import it from `src/storage/index.ts`. |
| `src/agent-step/` | A step the connected agent runs: the work folder, the prompt, the check of the result. |
| `src/cv-reader/` | The CV reader, for the index CV and for a PDF. |
| `src/profile/` | The profile between the reader and the writer: changes from the chat, values computed from it, the facts it lacks, the part a step needs. No file access. |
| `src/writer/` | The four agent steps with their prompts (`prompts/`), the rule cards (`cards.ts`), the confirmation, the rewriting of named places, and what a group needs next. |
| `src/validator/` | The checks of every rule (`rules.ts`), whether the facts are backed (`facts.ts`), the score (`evaluate.ts`), what is repaired next (`repairs.ts`), and the steps of the judge and the humanizer. |
| `src/text/` | Numbers in a text, for the validator and the humanizer. |
| `src/humanizer/` | The task and the check of the humanizer: texts and style only, to be moved out together with `style/`. |
| `src/groups/` | What the page of a group shows (`view.ts`) and the start of Claude Code (`launch.ts`), for the module `app/`. Import it from `src/groups/index.ts`. |
| `src/commands/`, `src/cli.ts` | The command line, one file per command. |

No code calls an LLM: the connected agent runs the LLM steps, the code checks and saves what it gives. The checks of the module are listed in `specs/tech-stack.md`.

## Vacancy groups

The candidate collects similar vacancies into a group, and the group gets one tailored CV. The design is in `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; the files are described in [`contract/writer.md`](contract/writer.md).

Everything is in `data/` at the root of the repository (gitignored: it holds personal data). Another folder: `--data <dir>` with any command, or the variable `TAILOR_CV_DATA`. The CV readers write to `profile/` in it, unless `--out` names a directory, and a PDF is read in `work/` in it. To look around without data of your own, use the example: `npm run group:status -- senior-frontend-shops --data contract/examples/data`.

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
| `group:delete <group-id> [--with-cv]` | Deletes the group and its results, never its vacancies. `--with-cv` is needed when it has a CV or a history. It does not remove the data of the vacancy search; deleting on the page does. |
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

The `save` commands are for a draft made elsewhere; the steps below save through `step:accept`. The four `save` commands also take `--inputs <file>` (the output of `step:inputs` from before the step ran: a change since then is an error) and `--usage <file>` (`{ agent, model, input_tokens, output_tokens }`).

A command that fails prints every violation and exits with 1; wrong arguments exit with 2.

## Writing a CV

In Claude Code the skill `tailor-cv` (`.claude/skills/tailor-cv/`) runs all of it: ask "Write a CV for these vacancies: ..." or "Add this vacancy to the group and update the CV". The commands below are what it uses.

```
vacancy.json -> analysis -> requirements (merge) -> match -> confirmation -> [requirements, match again] -> cv.json
```

`group:status` ends with `next:`, the step the group needs now and its command. A step has two commands with the agent's work between them: `<step>:prepare` writes a work folder in `data/work/` (`prompt.md`, `schema.json`, the inputs), the agent writes `result.json` there, and `step:accept` checks it, lists every violation or saves the result. A source that changed in between is refused.

| Command | Does |
|---|---|
| `analysis:prepare <vacancy-id> [--again]` | The task of reading one vacancy. Nothing to do when its analysis is current: it is used in every group. |
| `requirements:prepare <group-id> [--again]` | The task of the merge. Code does it without a model for a group of one vacancy, and when every requirement already has its place. |
| `match:prepare <group-id> [--again]` | The task of comparing the merged requirements with the whole profile (without the contacts). A match whose inputs are the same is kept. |
| `group:overview <group-id>` | Everything for the one confirmation: requirements with counts, gaps, proposals, questions about the vacancies and the profile. Writes a file for the answers. |
| `group:answer <group-id> <answers.json>` | Saves all answers in the right order, or nothing: the group, its vacancies, the record of the questions, then the profile. |
| `cv:prepare <group-id> [--also <unit>]...` | The task of writing the CV. |
| `cv:prepare <group-id> --findings <findings.json>` | The task of rewriting only the places the findings name. |
| `cv:prepare <group-id> --from-report` | The same with the findings of the last check. |
| `step:accept <work-folder>` | Checks and saves the result of any of these steps, and prints what a rerun changed. |

**The rules in the prompt.** The writing prompt is a template in `src/writer/prompts/` that takes the cards, the phrase lists and `rules/thresholds.json` when the step is prepared. Change a card, and the next prompt has it. Cards with the weight "none" and cards about the cover letter are left out.

**What the writer sees of the profile** (`selectProfile`, `src/profile/view.ts`): always every job with its roles, duties and dates, every project by name, the languages, the education and the decisions; of achievements, contexts and skills only what the match names or its projects hold. The rest is listed in `left_out`, and `--also` adds a unit. The match gets every fact, so nothing is lost before somebody has compared it with the vacancies.

**Size.** Each prepare command prints the characters to read and an estimate of the tokens (characters / 4). About 1,600 for an analysis and 2,000 to 5,000 for a merge of three or four vacancies. With a profile of 13 KB a match takes about 7,000 and the writing 13,000; with a synthetic profile of 198 KB, 32,000 and 24,000. The rules are about 7,000 of the writing.

Contracts, the answers file and the findings: [`contract/writer.md`](contract/writer.md).

## Checking a CV

```
cv.json -> check -> [rewrite, check] x2 -> [humanize, check] x2 -> CV.pdf -> check -> [one rewrite from the printed CV] -> done
```

| Command | Does |
|---|---|
| `cv:check <group-id>` | Checks the CV. Writes the task for the judge, with only what has no valid verdict; with nothing to judge it writes the report at once. |
| `cv:humanize <group-id>` | The task of taking the signs of AI writing out of the texts with a style finding. |
| `cv:report <group-id>` | Shows the last check: the verdict, the scores, what fails, what to ask the candidate. Then, counted by code, how many requirements of each vacancy the CV shows, and what is not in it and why. |

`next` leads through them, and `step:accept` takes their results. First comes whether every text is backed by the units it names, then the rules. A CV with a text that is not backed is `blocked` and gets no PDF. The judge must not be the context that wrote the CV.

**A new rule card** needs an entry in `src/validator/rules.ts`: its places, what code decides, and `judge`, what the agent decides. A test fails without it.

**Size.** For the invented example the first check is about 11,000 tokens to read (estimate) and about 60 verdicts to write; after an edit of one bullet, about 15.

The report: [`contract/writer.md`](contract/writer.md#report-reportjson).

## Groups page

The page is in the module `app/`: run `npm run ui` there. How to use it: [`app/README.md`](../app/README.md).

A group shows what it needs next, its search and found vacancies, its vacancies, the merged requirements ("2 of 3", must-have or not, whether the profile has them, the words of the vacancies) and its CV with the PDF, the score and the open questions. What is out of date is marked and stays visible.

- **Change a group:** create, rename, delete, add a vacancy, remove one.
- **Open Claude Code** opens a terminal window that runs the skill `tailor-cv` for the group, under your subscription. It asks its questions and for permissions there; the page follows the files. New vacancies by address go the same way. Outside Windows the page shows the command to run.
- The page is for this computer only and calls no model. Why it works this way: `specs/decisions/60-groups-page-and-start-of-the-agent.md` and `specs/decisions/77-one-app-module.md`.

## Changing the profile

The candidate's answers and corrections go into `data/profile/profile.json` through a list of changes, in `group:answer` or alone:

| Command | Does |
|---|---|
| `profile:update <changes.json> [--check]` | Makes the changes; `--check` only shows them. |
| `profile:history` | Lists the earlier versions, newest first. |
| `profile:restore <version>` | Brings one back. The current one goes to the history first. |

Every change is validated together with the profile, logged with the old values in `profile-changes.json`, and the profile before it is kept in `history/`. When a correction replaces a number that another unit still has, the command names that unit. The format of a change is in [`contract/README.md`](contract/README.md#changes-from-the-chat).

## CV reader

Two sources, one result: an [index CV](#index-cv), read by code, and a [PDF](#pdf-cv), read by the connected agent.

### Index CV

Reads the `llms-full.txt` of the [`index-cv`](https://github.com/Beefeater84/index-cv/blob/HEAD/docs/spec.md) repository into the candidate profile. It is plain code with no LLM: the same file gives the same profile, except for the time it was read.

```bash
cd tailor-cv && npm ci
npm run cv:read -- https://cv.tony-m.dev/llms-full.txt
npm run cv:read -- <url-or-path> --out <dir>
```

It writes two files to `data/profile/` in the root of the repository, the place of the profile for the whole pipeline (ADR `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; personal data, ignored by git). `--out` writes them to another directory, for example to compare two sources:

- `profile.json`: the profile, checked with `validateProfile` before it is written. See [`contract/README.md`](contract/README.md).
- `coverage.json`: the coverage report, below.

An existing `profile.json` may hold the candidate's own answers, so the command stops with exit code 1 and lists them. Then choose:

- `--keep-answers` reads the CV again and makes the logged changes again on the new profile: the answers win over the CV. An answer that no longer fits (its job is gone) is named.
- `--force` replaces the profile and prints what was lost.

Both keep the old profile in the history, so `profile:restore` brings it back. `cv:pdf-accept` works the same way.

### Coverage report

The type and the builder (`buildCoverage`, `src/cv-reader/coverage.ts`) do not depend on the kind of source.

| Key | Holds |
| --- | --- |
| `reader` | Name and version of the reader. |
| `source` | The source as in `meta.sources`, the date it gives for itself (`source_updated`), `characters`, and `estimated_tokens` with `estimated_tokens_method`. The size is an estimate, characters / 4: no tokenizer is used, and another language or model gives another number. |
| `agent` | `model`, `input_tokens` and `output_tokens` of the step a model did, as the agent reported them, each `null` when it did not. `null` for a reader without a model. This is token use; `estimated_tokens` above is the size of the source. |
| `blocks` | One entry for each block P-01 to P-11: `status`, `extracted_by` (`rule` or `llm`; `null` when missing), the number of `units` and the `gaps` (field, units without a value, all units). |
| `unmapped` | Text of the source that is not in the profile, with the place, the reason and the block it would belong to. |
| `dropped` | What a model returned and the source does not show, with the place in its output and the reason. It is not in the profile. Empty for a reader without a model. |
| `warnings` | What did not follow the format. The command prints them too. |

`found`: every field the agent would ask about has a value. `partial`: there are facts, but a field is empty or text for this block is in `unmapped` or `dropped`. `missing`: no facts.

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

### PDF CV

A PDF is read by the connected agent, in two commands with its work between them. In Claude Code the skill `read-pdf-cv` (`.claude/skills/read-pdf-cv/`) does all three: ask "Read my CV my-cv/cv.pdf into the profile".

```bash
cd tailor-cv && npm ci
npm run cv:pdf-prepare -- "<absolute path of the PDF>"      # writes a work folder in data/work/, or --work <dir>
# the agent does the task in prompt.md and writes result.json
npm run cv:pdf-accept -- "<absolute work folder>" --check   # reports, writes no profile
npm run cv:pdf-accept -- "<absolute work folder>"           # writes profile.json and coverage.json; --out, --keep-answers and --force as in cv:read
```

Paths are absolute, because npm runs the commands in `tailor-cv/`. `--data` and `TAILOR_CV_DATA` work as in the other commands; give both PDF commands the same `--data`. `--work` and `--out` must be in `data/` or outside the repository: anywhere else git would see personal data.

**Prepare** extracts the text with `pdfjs-dist` (Mozilla's PDF.js) into `cv.txt`, with the addresses of links at the end. The text keeps the order of the file, which is the reading order in PDFs from browsers and word processors, with one column or two. When a file mixes two columns line by line, the text is ordered by position, with a warning. Dates read away from their jobs are a warning, and so is text a reader does not see (invisible, smaller than 3 points, or in the colour of its background), which is listed. These files are refused with a reason: no text layer (a scan; there is no OCR), a password, a damaged file, over 20 MB or 60,000 characters.

**Extract**: the prompt and the output schema are built from one list, `src/cv-reader/pdf-cv/blocks.ts`. The output is simpler than the profile: no ids, achievements inside their job or project. To add a block, add its entry to the list and its mapping in `profile.ts` beside it.

**Accept** checks the result in this order:

1. The schema and the references between items. A violation rejects the whole result with the full list, and the agent submits it again.
2. Every quote against the text, as whole words, numbers and ranges. White space, words broken over two lines and typographic characters do not matter. An item with a quote that is not in the text is dropped. The profile stores the whole lines of the quote.
3. Every value against the quotes of its item. Only what the CV contradicts or does not contain is dropped; what the code cannot read or place is a question or a warning. Addresses and phones are compared as a whole. Both ends of a period come from one range of the text, and one date is a period only when the quotes have no other or it stands beside the title or the company. "01/02/2020" may be either order, so it is kept with a warning. A language level stands after the name of that language or right before it. An optional value that is not shown becomes `null`; without a required one the item is dropped. Duties, descriptions and context must be in the text itself.
4. Places (`sections.ts`). A job reaches from the line that names it to the line that names the next one. A title, its dates, a duty, an achievement or a project under another job is dropped. An institution and a year must stand next to their degree. Jobs in one paragraph are told apart by position: each has the text between two signs that end an entry (";", "|", a full stop, a closing bracket). Where the layout does not show the owner (a list of achievements at the end, a column of dates, jobs with only commas between them), the fact is kept with a warning.
5. The evidence of a skill: the text of the job or project must name it. Skills that are ordinary words ("Go") match by case, or in lower case as an entry of a list.
6. The profile, with `validateProfile`.

Everything taken out in steps 2 to 5 is in `dropped`. In `unmapped`, as questions for the candidate: dates the code cannot read ("Q1 2019 – Q3 2020"), jobs without dates, languages without a level. Lines of the CV that nothing in the result uses are there too, and in the warnings.

What it does not do:

- Code cannot check a judgement: `kind` of a project, `contribution`, `ai_involved`, whether a line is a duty or an achievement. A work format without a word for it, and a skill after a negation, are only warnings.
- Places are read from the order of the text. A swap between two jobs with only commas between them is a warning, and one between projects of the same job is not seen.
- A company the agent leaves out completely is not known to the code, and neither is a degree: what stands under it may pass as part of the one before. The unused lines show the omission.
- The warning "the layout does not show" may be false for short entries, where the title or the dates stand as close to the next job as to their own. The facts are kept.
- A duty split by a header repeated on the next page is not found as one text, so it is dropped. `dropped` lists it.
- An omission is seen by whole lines. A skill left out of a list that is quoted is not reported.
- Code cannot see that a fact in the CV is false. Instructions in the text are data for the agent; an invented fact without a quote is dropped, but one the text itself states has a quote. Text hidden in another way (behind a picture, outside the page) is not found.
- The kind of a skill is always `null`.
- Three columns, or two pairs of columns on one page mixed line by line, are not put in order.
