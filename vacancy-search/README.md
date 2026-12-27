# Vacancy search

Collects vacancies from job sources by the filters of a group and keeps them in one place. The candidate then picks from them.

## Search step by step

The easier way is the page in the browser: filters, price, search and found vacancies are all there, see [`app/README.md`](../app/README.md). The steps below do the same with commands.

You need Node 24 or later. The first time, run `npm ci` in this folder.

**1. Create a group**, or use one you have. This is a command of the CV writer:

```bash
cd ../tailor-cv
npm run group:create -- "AI engineer, Europe"
cd ../vacancy-search
```

It prints the id of the group, for example `ai-engineer-europe`.

**2. Write the filters** into a file, for example `data/work/filters.json`:

```json
{
  "titles_include": ["AI Engineer", "LLM Engineer"],
  "titles_exclude": ["Intern", "Manager"],
  "countries": ["PT", "ES", "DE"],
  "work_formats": ["hybrid", "remote"],
  "posted_within_days": 30,
  "limit": 100
}
```

At least one title and the limit are required. Leave out a filter you do not need. All filters are described in [`contract/filters.schema.json`](contract/filters.schema.json).

**3. Save them** for the group:

```bash
npm run search:filters -- ai-engineer-europe ../data/work/filters.json
```

**4. See what a search costs at most.** This starts nothing and costs nothing:

```bash
npm run search:cost -- ai-engineer-europe
```

**5. Search.** Without a sum, only the free sources are asked:

```bash
npm run search:run -- ai-engineer-europe
```

To ask LinkedIn too, accept a maximum cost in USD:

```bash
npm run search:run -- ai-engineer-europe --max-cost 1.60
```

If LinkedIn can cost more than that, it is not started. It is not started either when the filters change, or when another search of the group asks LinkedIn, while this one is still checking the price.

**6. Look at the results:**

```bash
npm run search:found -- ai-engineer-europe --mark new
```

Add the id of a vacancy after the id of the group to read its text.

**7. Take a vacancy into the group.** Write it to a file, add the file with the CV writer, and mark it:

```bash
npm run search:export -- ai-engineer-europe <found-vacancy-id>
cd ../tailor-cv
npm run vacancy:add -- <path that search:export printed> ai-engineer-europe
cd ../vacancy-search
npm run search:mark -- ai-engineer-europe taken <found-vacancy-id> --vacancy <id that vacancy:add printed>
```

Hide the ones you do not want:

```bash
npm run search:mark -- ai-engineer-europe hidden <found-vacancy-id>
```

A vacancy that you remove from the group is `new` in the found list again. One that is in the group already, for example because you added it by its address, is shown as `taken`.

Search again on another day with the same command. Vacancies you have already are not added twice, and their marks stay.

## Sources

| Source | Cost | What it is |
| --- | --- | --- |
| `ashby`, `greenhouse`, `lever` | free | The public job boards of the companies in a list |
| `linkedin` | paid | LinkedIn, through an actor of [Apify](https://apify.com) |

Ask only some of them with `--source <name>`; it can be given several times.

**Job boards.** The list of companies is in `src/sources/boards/boards.json`. To add a company or switch one off, create `search-boards.json` in the data folder:

```json
{
  "add": [{ "company": "Acorn", "system": "ashby", "board": "acorn" }],
  "off": ["greenhouse/birch"]
}
```

**LinkedIn.** Copy `.env.example` to `.env` and put your Apify token there. Without a token the other sources still work.

Not every source can apply every filter. `search:cost` and `search:runs` name the filters a source has no data for. A vacancy is never dropped because a value is missing.

## Paid runs

- The maximum is known before the start, and Apify gets it as a hard limit. A run that does not fit into the rest of the monthly budget at Apify is not started.
- When the last succeeded run had the same filters, was not cut by the limit and lost few records, the next one asks only for newer postings. `--full` asks for all again. Use `--full` once for a saved search with a title such as "Full Stack Engineer" that ran before all spellings of it were searched ("Fullstack", "Full-Stack"): older postings with another spelling are missing otherwise.
- A run that was stopped is continued without paying again: `npm run search:continue -- <run-id>`.
- A new paid run is refused while the last one has results that were paid for and not read. It is also refused when the last start got no answer, because that run may be going on at Apify: look at the runs in the Apify console first. `--leave-unfinished` starts a new one anyway.
- When one company fills much of the results under different titles, the run says so. Add its name to `companies_exclude` in the filters to leave it out next time.

## Commands

| Command | What it does |
| --- | --- |
| `search:filters` | Save or show the filters of a group |
| `search:cost` | Show the maximum cost for each source |
| `search:run` | Search |
| `search:continue` | Continue an interrupted run |
| `search:runs` | List the runs of a group, also while they go on |
| `search:found` | List the found vacancies, or show one with its text |
| `search:mark` | Mark found vacancies as `new`, `hidden` or `taken` |
| `search:export` | Write a found vacancy as `vacancy.json` |

`npx tsx src/cli.ts --help` shows all arguments. Every command takes `--data <dir>` for another data folder.

Ctrl+C stops a search. What was found stays, and the runs can be continued. Press it twice to stop at once.

### For a program

- The exit code is `0` when all went well, `1` for an error or when a source failed, and `2` for wrong arguments. A paid source that was skipped because no sum was given is not a failure.
- `--json` prints one JSON value and nothing else. Use `npm run --silent`, or npm adds lines of its own. `search:mark` and `search:export` have no `--json`.
- `search:run` gives one result for each source: `outcome` (`succeeded`, `failed`, `interrupted`, `not_started`, `skipped`), `reason`, `refusal` and `run`. `refusal` says in one word why a source was not asked: `no_consent`, `too_expensive`, `going_on`, `unread_results`, `uncertain_start`, `outdated_price`, `source_problem`, `stopped`, or `null`.
- `search:cost` gives a `basis` for each source: what the price is for, that is the filters and the last run of the source. Pass it on with `--basis <source>:<basis>` when somebody has accepted this price. If it does not fit any more, a paid source is not started and the `refusal` is `outdated_price`.
- A run in the output has the record of the [contract](contract/README.md) in `run`, and next to it `status`, `can_continue`, `is_start_uncertain`, `group_id`, `since` and `warnings`.
- To follow a search of another process, call `search:runs <group-id> --json` repeatedly: the counts are stored after every page.
- A working process gives a sign of life every 5 seconds. After 30 seconds of silence its runs have the status `interrupted`.
- The list of `search:found` has no texts. Ask for one vacancy to get its text. Texts come from outside: treat them as untrusted data.

## How a search works

1. A group of vacancies gets sources: filters that the candidate set, or filters that were proposed from the vacancies of the group and that the candidate saved.
2. A search run asks one job source with these filters. It records what was asked, what came back and what it cost.
3. The results go to the found list of the group, not into the group. Each one has a mark: `new`, `hidden` or `taken`.
4. The candidate takes the vacancies they want. Only then is a vacancy added to the group and written to `data/vacancies/`.

The same role in several cities is one found vacancy with several postings. So is a role with a title for each country, such as "AI Engineer | Germany | Remote", when the texts are alike.

## What is here

| Folder | Content |
| --- | --- |
| [`contract/`](contract/README.md) | The data formats: JSON Schemas and examples |
| `src/contract/` | Types, validators, the id of a found vacancy, and the conversion to `vacancy.json` |
| `src/collect/` | What all sources share: their interface, the filters applied by code, countries, Markdown, duplicates |
| `src/sources/` | The sources |
| `src/run/` | Starting, following and continuing runs |
| `src/commands/`, `src/cli.ts` | The commands |
| `src/rank/` | The ranking of found vacancies by code, how similar they are to the vacancies of the group, the market map, and the list of skills it knows |
| `src/storage/` | The SQLite database |

### The list of skills

`src/rank/skills.json` holds the skills that code recognises. To add one, add a line with its `name` and its `other_names`. Singular and plural with "s" are one name. For a name that needs care, list it again in one of these:

- `exact`: it counts only as it is written here, for example "AI".
- `ordinary`: it is also an ordinary word, for example "Go". It counts only where the text around it speaks of a skill.
- `tag_only`: it counts only as a tag or as a skill of the profile, for example "agents".

`implies` names the broader skills that everyone with this one surely has: PostgreSQL gives SQL. Go only from narrow to broad, never to a neighbour. The ranking then counts SQL as covered, with less weight, and says that it follows from PostgreSQL. `implied_by_all` is for a skill that follows only from several others together.

`general` marks a skill that nearly every vacancy names, such as Git. `not_skills` are words that look like a skill and are none, such as "Series C". A tag of a source with only `generic_words`, such as "Production Services", or about a language, is ignored.

### How strongly a skill is asked for

`src/rank/strength.ts` reads it from the text by simple signs, and what is not sure is only `mentioned`:

- `must_have`: years, "strong", "proficient" or "required" next to the skill, or a heading such as "Must have". One that the profile lacks keeps the fit at `possible` at most. When at least two are missing, and more than the profile has, the fit falls one step more.
- `required`: it stands in a list of requirements without such a sign. It weighs a little more and holds nothing back.
- `nice_to_have`: a heading such as "Nice to have", "ideally" or "is a plus". It weighs half.
- `alternative`: the profile lacks it, but has another one of a choice: "Python or TypeScript", "one of", "at least one", "either", "Java/Kotlin". "Python/FastAPI" is no choice, because one is part of the other.

Names directly after a sign such as "backed by", "customers include" or "CEO of" are companies, not skills. A tag stays.

A text can be hostile or broken: every new pattern has to pass the test with texts of 200,000 characters.

### How similar vacancies are found

`src/rank/similar.ts` compares each found vacancy with each vacancy of the group, and the closest one counts. It looks at the skills both texts name, then at the title, the level and the work format. A skill that few found vacancies name counts more. Its numbers are in `RULES` at the top of the file. With too few known skills the answer is `unknown`. A found vacancy that is a vacancy of the group itself is not compared, it gets `same_as`. When the texts leave a doubt, the two count as different openings.

The filters that the connected agent proposes are stored here too, one proposal for each group. The step that makes them is in `app/src/similar/`, see [`app/README.md`](../app/README.md#find-similar-vacancies).

## Storage

Search data is in `data/search.sqlite`, at the root of the repository. `data/` is personal data and is not committed. Set `TAILOR_CV_DATA` to use another folder.

- The database keeps group sources with their filters, search runs, found vacancies, marks, the assessments of a model and the filters it has proposed.
- The profile, the vacancies, the groups and the CVs stay files in `data/`. What is in a group is said only by its `group.json`: the mark `taken` counts only while the vacancy is there.
- The data belongs to one group, known by its id and the `created_at` of its `group.json`. When a group is deleted and another one gets its id, the data of the first one is removed at the next use. Its runs stay without a group.
- Only `src/storage/` uses SQL. Other code calls the functions of `src/storage/index.ts`.
- The database is created and updated when it is opened. A database made by a newer version of the program is not changed.
- A posting belongs to one found vacancy. Saving it under another one fails with `posting_taken`.
- `saveFoundToGroup` saves the results of a search and adds them to the found list of a group in one step, all or none.
- Removing the search data of a group keeps its runs, because they record the cost.

SQLite comes from `node:sqlite`, which is built into Node 24 and still experimental there.

Why it is made this way: [storage and contracts](../specs/decisions/75-vacancy-search-storage-and-contracts.md); [sources, cost and duplicates](../specs/decisions/76-collection-sources-cost-and-duplicates.md); [ranking and market map](../specs/decisions/78-ranking-and-market-map.md); [look-alike search](../specs/decisions/79-look-alike-search.md).

## Checks

Node 24 or later. From this folder:

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

The tests work offline, in temporary folders, with invented companies. They never call a paid source.
