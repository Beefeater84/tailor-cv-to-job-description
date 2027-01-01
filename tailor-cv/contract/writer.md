# Contracts of the writer's files

The files between the steps of the writer, and the tailored CV the PDF creator prints. The decision is `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`; the candidate profile has its own contract, [`README.md`](README.md).

| File in `data/` | Schema | Holds | Made by | Read by |
|---|---|---|---|---|
| `vacancies/<id>/vacancy.json` | `vacancy-reader/contract/` | Copy of the vacancy reader's output | `addVacancy` | analysis |
| `vacancies/<id>/analysis.json` | [`analysis.schema.json`](analysis.schema.json) | The reading of one vacancy, V-01 to V-13, and the candidate's answers about it | agent, code | merge, CV |
| `groups/<id>/group.json` | [`group.schema.json`](group.schema.json) | Name and vacancy ids | `createGroup` | all steps |
| `groups/<id>/requirements.json` | [`requirements.schema.json`](requirements.schema.json) | The merged analysis with counts | agent, code | match, CV, validator, page |
| `groups/<id>/match.json` | [`match.schema.json`](match.schema.json) | How the profile covers each merged requirement | agent | confirmation, CV, page |
| `groups/<id>/confirmation.json` | [`confirmation.schema.json`](confirmation.schema.json) | The candidate's answers about the group | code | CV |
| `groups/<id>/cv.json` | [`cv.schema.json`](cv.schema.json) | The tailored CV | agent, code | PDF creator, validator, page |
| `groups/<id>/report.json` | [`report.schema.json`](report.schema.json) | The check of the CV: results, scores, verdict | agent, code | next step, page |

- **Example:** [`examples/data/`](examples/data/) is a complete invented `data/` folder: a group of three vacancies with every file, and a fourth vacancy that is analysed but not in the group.
- **Code:** `src/contract/writer/`: types, `validateAnalysis`, `validateGroup`, `validateRequirements`, `validateMatch`, `validateConfirmation`, `validateCv`, `validateReport`, `validateDraft`, `WRITER_SCHEMAS`, `DRAFT_SCHEMAS`. The files are read and written by `src/storage/`.

`pdf-report.json` is a contract of the PDF creator: `pdf-creator/contract/README.md`.

## Common rules

- The rules of ADR 8 apply: `schema_version` is `MAJOR.MINOR`, every key is present, `null` means no value, a list or a string is never empty.
- **Producer and consumer.** The stored schemas are those of the producer: exactly this version, no unknown keys. A consumer accepts any version with the same major number and ignores the keys it does not know. To validate as a consumer, take the stored schema, replace the `const` of `schema_version` with the pattern `^1\.[0-9]+$` and remove every `additionalProperties: false`; everything else stays. In this module that is `consumerSchema(schema)`, or `validateCv.consumer(value)`; the storage reads files this way and writes them strictly. Another module, for example `pdf-creator/`, reads the schema file and does the same two changes in its own code.
- **Validation** has two steps: the schema, then the references. A `ContractError` lists every violation of the failed step with its path, for example `/matches/0/units/1: unknown profile unit "languages/9"`. A validator called with the related files (`validateCv(cv, { requirements, profile })`) also checks the links to them; without them it checks the file alone, which is right for a stale file.
- **Drafts.** The agent gives a draft: the contract without the keys only code writes (`schema_version`, `group_id` or `vacancy_id`, `created_at`, `usage`, `inputs`, counts, unions, answers of the candidate). A draft that has one of them is rejected, so a model can never write a count or confirm its own proposal. The JSON Schemas of the drafts, for the prompts, are `DRAFT_SCHEMAS`.
- **`usage`** is the token use as the agent reported it, or `null`.
- **Ids** in the files: `req-`, `resp-`, `prob-` in one vacancy, `mreq-`, `mprob-` in a group. A step that runs again keeps the id of an item that means the same: answers of the candidate are found by id.

### Inputs and staleness

`inputs` lists what a file was built from, with a hash of each. A file is **stale** when an input changed or when a file it is built from is stale. A hash covers only the part the file depends on:

| File | Inputs | Not covered, so it makes nothing stale |
|---|---|---|
| `analysis.json` | the vacancy | `fetched_at` |
| `requirements.json` | the vacancy ids of the group, the analysis of each | the group's name; the company; who confirmed a value |
| `match.json` | the merged requirements (text, kind, members), the profile | counts, title, seniority, problems; `meta` and `decisions` of the profile |
| `cv.json` | the vacancy ids, the whole `requirements.json` and `match.json`, the profile | `meta` of the profile; the questions of the match; the order of members and units |

`confirmation.json` is different: it is current when nothing waits for an answer, because each answer has the hash of what was confirmed. Its `inputs` (the vacancy ids and the requirements read from each vacancy) only say for which vacancies the rerun after the answers is allowed. While something is open, or an answer that corrects a requirement or a match is not carried out, `cv.json` is stale too.

The states are `missing`, `current`, `stale` and `broken`. A broken file does not match its contract; saving the result again replaces it and keeps the broken one beside it as `<name>.broken-<time>`.

## Vacancy analysis: `analysis.json`

- A single value (`title`, `company`, `seniority`, `company_context`, `industry`, `market_types`) is `{ value, origin }` or `null`.

| `origin.kind` | Meaning | `quote` | `date` |
|---|---|---|---|
| `vacancy` | Read from the vacancy | required | `null` |
| `proposal` | The agent's own knowledge or reading; not used until the candidate answers | optional | `null` |
| `agent_confirmed` | A proposal the candidate confirmed | optional | the day |
| `candidate` | Given or corrected by the candidate | `null` | the day |

- `requirements`: `id`, `text`, `kind`, `priority` (`must_have`, `nice_to_have`), `priority_source` (`stated`, `unmarked`, `candidate`), `quote`. An `unmarked` requirement is must-have (V-05).
- **Quotes** are checked by code. The quote of a requirement or a responsibility must be in `description`, other quotes anywhere in the vacancy. Only whitespace may differ: Markdown marks and letter case count, so `Strong **TypeScript**` is quoted with its asterisks. A keyword must be in the vacancy as whole words, in any letter case; Markdown marks, escapes and link targets are ignored, so `C\#` in the text is found as `C#`.
- `title` and `company` are filled by code: from `vacancy.json`, or from the candidate's answer.
- `problems` are never of kind `vacancy`: all of them are proposals (V-13).
- `review` holds the candidate's answers: `item`, `decision` (`confirmed`, `corrected`, `skipped`), `value`, `proposed` (what the analysis had), `page_value`, `date`. Code applies them to the values above and applies them again after a new analysis, so read the values, not `review`. A skipped item can be answered later, from `proposed`. Items: `title`, `company`, `extraction` (the text of the LLM fallback), `seniority`, `company_context`, `industry`, `market_types`, `technical_role`, `ai_role`, `requirements/<id>` (its priority), `problems/<id>`.
- When the text of the vacancy was **replaced**, the new analysis keeps a confirmed value only if it reads the same value again. A corrected value stays; when the page now states something else, `page_value` has it and the candidate is asked again. A skipped item is asked again when there is a new value for it. The text of the LLM fallback is always confirmed again.

## Merged requirements: `requirements.json`

The agent gives `target_title`, `seniority`, `problems`, and for each merged requirement `id`, `text`, `kind` and `members`. Code does the rest:

- every requirement of every vacancy must be in exactly one merged requirement; a problem of a vacancy in at most one problem of the group;
- `vacancy_count`: a vacancy counts once, however many of its requirements are members. `must_have_count`: the vacancies where at least one member is must-have. `priority`: must-have when that is at least half of `vacancy_count`;
- the order: more vacancies first, then must-have first (GEN-02). Equal ones are ordered by `must_have_count` and then by id, so the order does not depend on the draft;
- vacancies and members are in the order of their ids, so the order in which vacancies were added changes nothing;
- `keywords`, `responsibilities`, `areas_of_work`, `industries`, `market_types` and `languages` are unions with the vacancies of each value. Texts that differ only in letter case or whitespace are one value. The highest level of a language wins;
- `technical_role` and `ai_role` are true when true in at least half of the vacancies.

The quotes behind a merged requirement are found through `members` in the analyses.

## Match: `match.json`

One entry per merged requirement: `status`, `units`, `missing`, `question`. `covered` and `partial` name the profile units, `partial` says what is missing, a `gap` has no units. `question` is what to ask the candidate (GEN-03).

**References to the profile** are the same in `match.json` and `cv.json`: the id of a job, project, achievement, skill or period note, or a path for a block without ids: `person`, `search`, `contacts`, `languages/<n>`, `education/qualifications/<n>`, `education/certifications/<n>`, `hobbies/<n>`. `<n>` counts from 0 and holds for the profile hash in `inputs`. `profileUnits(profile)` lists all of them with labels.

## Confirmation: `confirmation.json`

Answers about the group only. Items: `target_title`, `seniority`, `problems/<id>`, `requirements/<id>` (the merged requirement together with its match). Each has the hash of what was confirmed, so only new and changed items are asked again.

- A corrected title, seniority or problem is applied to `requirements.json` by code, now and after every later merge. A corrected requirement or match (`answer` says what is wrong) stays open until the merge or the match gives something else.
- A skipped title is not possible; a skipped seniority or problem is taken out of `requirements.json` and can be answered later, from `proposed` and `members`.
- `rerun_allowed` is `true` from the moment every item is answered until the next match or CV is saved. Only then does `afterAnswers` work, once.
- `via: "rerun"` marks a requirement or match that changed when the merge and the match ran again with the candidate's answers. It is not asked a second time. A changed title, seniority or problem is a new proposal and is asked.
- `profile_questions` records every question about the profile the candidate was asked, also the skipped ones (ADR 43), so that the validator can tell a missing fact from a question nobody asked: `id`, `unit` (a profile id, `person`, `search`, `contacts`, or `null` for something new), `field` (of the unit, or the block of the profile), `requirement_id`, `period` (a career gap), `question`, `decision` (`answered`, `skipped`), `answer`, `date`. It never blocks the CV. The facts themselves go into the profile.

The order for one confirmation, without a second question. `group:answer` does step 2 from one file, and `group:status` names the next step:

1. `openItems` (`group:questions`): show everything once.
2. `confirmGroup`, then `answerVacancy` for each vacancy, then `recordProfileQuestions` (`group:asked`), then the facts about the candidate into the profile.
3. `refreshRequirements`, or a new merge when the candidate corrected it.
4. A new match, saved with `afterAnswers` (`--after-answers`). It is needed even when nothing changed in it: it carries the confirmation over the new counts. It is refused when a correction of the candidate changed nothing.
5. `saveCv`. It refuses while anything is stale or open.

An answer about the profile recorded later, when everything is answered, allows one more rerun in the same way.

### The answers file

`group:overview` writes it with the questions filled in, `group:answer` reads it. It is tried on a copy first, so a wrong answer saves nothing.

| Key | Holds |
|---|---|
| `shown` | a hash of the items and values the overview showed, written by `group:overview`. When they have changed since, the answers are refused: the candidate has not seen the new ones. |
| `group` | `[{ item, decision, answer }]`, as in `group:confirm` |
| `vacancies` | for each vacancy id `[{ item, decision, value }]`, as in `vacancy:answer`. An answer about a problem of the group is also the answer about the problems it is made of. |
| `profile_questions` | every question asked, with `decision` and `answer`, as in `group:asked` |
| `profile_changes` | the facts of the answers: [Changes from the chat](README.md#changes-from-the-chat) |
| `rest` | `true`: the candidate agreed with everything else as shown. It never covers `extraction`, the text of the LLM fallback: that needs its own answer. |

## Tailored CV: `cv.json`

The PDF creator needs this file only. It validates it with `cv.schema.json` and imports no code.

| Key | Prints |
|---|---|
| `header` | `name`; `title.text`; `location` (`city`, `time_zone`, `work_format`); `contacts` |
| `summary` | lines, each on a new line; `part` says which question of SUM-01 it answers |
| `competencies`, `skills` | lists of short texts |
| `experience` | entries in print order. `type: "job"`: `company`, `positions` (titles with periods), `intro`, `bullets`. `type: "line"`: one line with an optional period, for a note between jobs or older jobs in short |
| `projects` | `name`, `period`, `link`, `intro`, `bullets` |
| `education` | one line each: `title`, `institution`, `year` |
| `hobbies` | list of short texts, last section |

- The sections are printed in the order of this table (GEN-06), with standard names (GEN-04): Summary, Competencies, Skills, Experience, Projects, Education, Hobbies. A section that is `null` is left out.
- Texts are plain, without Markdown or HTML, and are printed as they are. Periods are `YYYY`, `YYYY-MM` or `present`; the PDF creator chooses the format.
- `units` (where a text comes from) and `requirements` (which merged requirements it answers) are for the validator and the groups page and are never printed. Ids (`job_id`, `project_id`, `unit`) are not printed either.
- Code checks: every reference exists; each text of a job or a project names at least one unit of it (the job, a project, an achievement), nothing of another one, and no skill whose evidence is all elsewhere; the period of a single line is the span of the jobs, projects and notes it names; the name, contacts, company, titles, periods, project names, links and education equal the profile. Whether the city, the time zone and the texts are true to their units is a check of the validator, like all writing rules: the contract accepts a CV that breaks a rule, so that the rule can be reported.
- `sources` lists the vacancies with their `source_url`.

### Rewriting named places

`cv:prepare <group-id> --findings <file>` gives the agent the current CV and a list of findings, and `step:accept` changes only the places they name. Code: `src/writer/revision.ts`. `--from-report` takes the findings of the last check instead of a file.

A finding is `{ rule, place, quote, reason }`, with an optional `or_at`: other places where the same thing can be fixed instead, and `check`: which check of the rule it is (`skill:<requirement>`). In the task every finding gets an `id`. `rule` is the id of a card, or `null` when a text says more than its units. `place` is a JSON pointer into `cv.json`: `/experience/0/bullets/2`, `/summary/1`, or a list such as `/skills`. `quote` is the text it is about, or `null`.

The agent answers with `changes` (`{ place, value }`, the whole new value in the shape of that place; `null` takes an entry out of its list) and `unchanged` (`{ id, place, reason }`: a finding that needs a fact the profile does not have; the `id` may be left out when only one finding is about the place). A change outside the named places is refused, and so is a finding nobody answered. To add or reorder entries, the finding names the list. The CV must be current; the result goes through every check of `cv.json` and does not add to the history.

## Report: `report.json`

What the validator found in one `cv.json`. The decisions are `specs/decisions/43-validator-checks-and-score.md` and `specs/decisions/59-validator-steps-and-report.md`; the code is `src/validator/`.

| Key | Holds |
|---|---|
| `verdict` | `blocked`: a text is not backed by the profile, no PDF is made. `failed`: a rule of weight 1.0 or LAYOUT-03 fails. `passed`: everything else. |
| `preliminary` | `true` while a check waits for the PDF. |
| `scores` | `cv` and `style`, 0 to 100 or `null`. They compare versions of one CV; do not show them as a chance of an interview. |
| `unbacked` | the texts that say more than the profile |
| `rules` | each rule with `set` (`cv`, `style`, `layout`), the `weight` used, `result`, `value` (its part of the weight) and `places` |
| `rules[].places` | what was checked: `place`, `at` (JSON pointers for a repair), `whole` (a test of the whole CV or a section), `result`, `checked_by`, `quote`, `reason` |
| `page_excess` | by how much the printed CV is too long |
| `rounds`, `edits`, `reverted`, `declined`, `verdicts` | the state of the repairs and the kept verdicts of the agent |

- **`place`** is a JSON pointer, one with a number (`/summary/2#12%`), or a name: `keyword:<term>`, `keyword:<term>@<pointer>`, `context:<requirement>`, `problem:<id>`, `skill:<requirement>`, `language:<name>`, `industry:<name>`, `market:<name>`, `gap:<start>..<end>`. Use `at` to find the text, not `place`.
- **`partial`** at a place: the CV has the keyword only in another form, `reason` names the exact wording to add.
- **Questions for the candidate** are the places with `not_asked`, `missing_fact` those they were asked before.
- **Stale:** when the bytes of `cv.json` are not those of `cv_sha256`, when the PDF in the folder is not the one of the report (new, replaced or gone), when the candidate was asked more, or while `edits` wait for a check. An older report stays in place until the next check: compare `cv_sha256` before you show it.
- The report is moved to the history together with its CV.
