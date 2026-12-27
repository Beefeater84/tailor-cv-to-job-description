# Ranking of found vacancies: an estimate by code for all, a reading by the connected agent for the best, and a market map

Status: accepted
Date: 2026-12-27
Issue: Ranking of found vacancies and the market map (#78)
Affects: look-alike search (#79); `vacancy-search`, `tailor-cv`, `app`

## Context

A search gives hundreds of vacancies, and a CV works best for 3 to 5 of them. The candidate needs to know which ones to look at first, and what the market asks for. A model that reads every text is slow and uses much of the subscription. Code alone cannot understand a text, and the sources often leave out data (ADR `76-collection-sources-cost-and-duplicates.md`).

The approach is in [a comment on the ranking task (#78)](https://github.com/Beefeater84/tailor-cv-to-job-description/issues/78#issuecomment-8122038178). The owner left the decisions of this epic to the agent and has not reviewed them yet.

## Decision

### Two stages

- **Estimate, by code, for all found vacancies.** It compares the skills of the text, the title and the tags with the profile, and the title, country, work format, language and years. It gives a band (good, possible, poor), a score for the order inside the band, and the facts behind both. It costs nothing and is made again after every change. The rules are in "The estimate" below.
- **Reading, by the connected agent, for the best.** It uses the steps of ADR `34-vacancy-groups-and-writer-pipeline.md`, 20 vacancies at a time in batches of 10. New vacancies are taken in the order of the estimate, and those it calls poor are left out unless the user asks. The code calls no model. It starts only when the user asks, because it uses the subscription.
- The page never mixes them up: an estimate says what is in common ("Many skills in common"), a reading says how it fits ("Good fit"). The score is not shown: it is good only for the order.

### Missing data is unknown

- When the vacancy or the profile says nothing about the country, the work format, the language or the years, the answer is `unknown`, and it lowers nothing. It is never a "no".
- Skills are different: one that the vacancy asks for and the profile does not name does lower the estimate.
- When too few skills are recognised, the band is a guess in the middle, and the result says so. Skills never lower such a guess. Another profession in the title, or facts such as the country, still do.
- "Not in the profile" is not "the candidate cannot". The page says how to add a skill that is really there.

### The estimate

- **Strength.** The text says how strongly it asks for a skill: `must_have`, `required`, `mentioned` or `nice_to_have`, from the most weight to the least. Code reads it from simple signs, and what is not sure is `mentioned`.
- **Choices.** In "Python or TypeScript" one of the skills is enough. When the profile has one, the other weighs almost nothing and is not shown as missing.
- **Must-haves.** A missing one keeps the band at possible at most. When at least two are missing, and more than the profile has, the band falls one step more.
- **Title.** A title of another profession makes the vacancy poor, a neighbouring one lowers the band by one. When the profile has no skill of the title, the vacancy is not good.
- **Facts.** Country, work format, language and years lower the band by one each when they clearly do not suit. A vacancy for much less experience than the candidate has is lowered too.
- **Not asked for.** Names after signs such as "backed by" or "customers include" are companies, and the product of the company itself is no skill it asks for.

### The vocabulary

- The skills that code recognises are in the repository, `vacancy-search/src/rank/skills.json`, with their other names. Names that are also ordinary words, such as "Go", need a sign in the text that a skill is meant. The skills of the profile and the tags of the sources join at run time. A skill that is known only from the tags of other vacancies counts in the market map, and never in an estimate, so one vacancy does not change the estimate of another.
- A narrow skill implies the broader one: PostgreSQL in the profile covers SQL, with less weight, and the result says what it follows from. It never goes to a neighbour or from broad to narrow.
- General skills, such as Git, are marked. Missing ones lower nothing, and the market map shows them apart.

### Where things live

- `vacancy-search` has the ranking, the market map and the stored readings. It defines the summary of the candidate it needs (`contract/candidate.schema.json`), and checks it.
- `tailor-cv` makes this summary, and the longer brief for the model, from the profile.
- `app/src/rank/` joins them and has the step for the agent, because it needs both, and only `app/` may import other modules (ADR `77-one-app-module.md`).
- Readings are in the table `assessment` of `data/search.sqlite`, one for each group and found vacancy. They go with the search data of the group.
- The server makes the ranking in a thread of its own and keeps it until the vacancies, what is hidden, the readings, what is being read now or the profile change.
- A ranking has a time limit. When it fails or takes too long, the page shows the last order it has and says so. It is not tried again by itself: only after a change, or when the user asks.

### What the model gets, and what makes a reading outdated

- It gets a brief of the profile: jobs, projects, results, skills, languages, education and what the candidate looks for. No name and no contacts. Long texts are cut. Texts of vacancies are marked as untrusted.
- A reading is stored with two hashes: of the parts of the vacancy the model read, and of the whole brief except the total years of work. The years grow with time alone, and the dates behind them are in the brief. When one of them has changed, the reading is outdated. It is shown as outdated, never deleted, and offered again.
- Dates and addresses of postings are not in the hash, because they change with every search.

### Two windows

- A prepared batch keeps its vacancies for 60 minutes after its last sign of life, so another window does not read them too. The open batches of a group are in `data/work/open-assessments-<group>.json`. A batch is given back when its answer is saved, or by hand with `rank:drop`.
- The page says how many vacancies are being read now, and does not offer them.

### What code checks

- Each quote is in the title, a place or the text of the vacancy, in whole words. Each reference is in the brief. Exactly the given vacancies are answered.
- What is covered must be shown by the profile. The units `person` and `search` show no work, and a language shows only itself.
- A restriction (country, right to work, language, moving, other) stops the candidate, or does not, only when a fitting unit of the profile says so: `search` for a country, a language for a language. For `other` this is possible only for the work format, working hours and education. Everything else is `unknown`, and the candidate checks it.
- The profile has no field for a right to work or a citizenship, so these are always `unknown`.
- A vacancy with a restriction that stops the candidate is `poor`. A `poor` one needs such a restriction or a missing requirement, a `good` one needs something covered.
- Code checks that something fitting stands behind an answer. It cannot check that the judgement is right.

### The final order

1. The band. A current reading decides it, else the estimate. An outdated reading can lower the band of the estimate, but never raise it.
2. In one band, the better known first: current reading, outdated reading, estimate. Among the poor it is the other way round, because an estimate is wrong more often than a reading.
3. The score of the estimate.

Without a profile there is no ranking, and the list is by date.

### The market map

- For each skill: how many of the found vacancies ask for it, and what the profile says about it. Hidden vacancies do not count.
- All counts come from code. A model never writes a number.

## Consequences

- A vacancy the estimate wrongly calls poor is not read by itself. The reason is shown, so the candidate can notice it, and the agent can be asked to read it.
- A skill that is not in the vocabulary, the tags or the profile is not seen. Adding one is a line in `skills.json`.
- Any change of the brief, apart from the years, makes all readings of all groups outdated, also a change that does not matter for them.
- The strength of a skill is read from signs, so it is sometimes wrong. A wrong must-have can cost a vacancy its good band. The page names the skill.
- The bands rest on thresholds in `vacancy-search/src/rank/fit.ts`. They are constants to change when they are wrong.
- Look-alike search (#79) can use the same skills and the same order for its results.
- This extends ADR `60-groups-page-and-start-of-the-agent.md`: the page starts a second fixed task, the reading, in the same way and with the same safety rules. The database of the search now has version 6, not 5 as in ADR `77-one-app-module.md`.
