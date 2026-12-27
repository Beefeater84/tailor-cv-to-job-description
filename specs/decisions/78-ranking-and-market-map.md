# Ranking of found vacancies: an estimate by code for all, a reading by the connected agent for the best, and a market map

Status: accepted
Date: 2026-12-27
Issue: Ranking of found vacancies and the market map (#78)
Affects: look-alike search (#79); `vacancy-search`, `tailor-cv`, `app`

## Context

A search gives hundreds of vacancies, and a CV works best for 3 to 5 of them. The candidate needs to know which ones to look at first, and what the market asks for. A model that reads every text is slow and uses much of the subscription. Code alone cannot understand a text, and the sources often leave out data (ADR `76-collection-sources-cost-and-duplicates.md`).

The owner agreed to the approach in [a comment on the ranking task (#78)](https://github.com/Beefeater84/tailor-cv-to-job-description/issues/78#issuecomment-8122038178).

## Decision

### Two stages

- **Estimate, by code, for all found vacancies.** It compares the skills of the text, the title and the tags with the profile, and the title, country, work format, language and years. It gives a band (good, possible, poor), a score for the order inside the band, and the facts behind both. It costs nothing and is made again after every change.
- **Reading, by the connected agent, for the best.** It uses the steps of ADR `34-vacancy-groups-and-writer-pipeline.md`, 20 vacancies at a time in batches of 10. New vacancies are taken in the order of the estimate, and those it calls poor are left out unless the user asks. The code calls no model. It starts only when the user asks, because it uses the subscription.
- The page never mixes them up: an estimate says what is in common ("Many skills in common"), a reading says how it fits ("Good fit"). The score is not shown: it is good only for the order.

### Missing data is unknown

- What the vacancy or the profile does not say is `unknown`, and lowers nothing. It is never a "no".
- When too few skills are recognised, the band is a guess in the middle, and the result says so.
- "Not in the profile" is not "the candidate cannot". The page says how to add a skill that is really there.

### The vocabulary

- The skills that code recognises are in the repository, `vacancy-search/src/rank/skills.json`, with their other names. Names that are also ordinary words, such as "Go", need a sign in the text that a skill is meant. The skills of the profile and the tags of the sources join at run time. A tag of one vacancy does not change the estimate of another.
- A narrow skill implies the broader one: PostgreSQL in the profile covers SQL, with less weight, and the result says what it follows from. It never goes to a neighbour or from broad to narrow.
- General skills, such as Git, are marked. Missing ones lower nothing, and the market map shows them apart.

### Where things live

- `vacancy-search` has the ranking, the market map and the stored readings. It defines the summary of the candidate it needs (`contract/candidate.schema.json`), and checks it.
- `tailor-cv` makes this summary, and the longer brief for the model, from the profile.
- `app/src/rank/` joins them and has the step for the agent, because it needs both, and only `app/` may import other modules (ADR `77-one-app-module.md`).
- Readings are in the table `assessment` of `data/search.sqlite`, one for each group and found vacancy. They go with the search data of the group.
- The server makes the ranking in a thread of its own and keeps it until the vacancies, what is hidden, the readings or the profile change.

### What the model gets, and what makes a reading outdated

- It gets a brief of the profile: jobs, projects, results, skills, languages, education and what the candidate looks for. No name and no contacts. Long texts are cut. Texts of vacancies are marked as untrusted.
- A reading is stored with two hashes: of the parts of the vacancy the model read, and of the whole brief. When one of them has changed, the reading is outdated. It is shown as outdated, never deleted, and offered again.
- Dates and addresses of postings are not in the hash, because they change with every search.

### What code checks

- Each quote is in the title, a place or the text of the vacancy, word for word. Each reference is in the brief. Exactly the given vacancies are answered.
- A restriction (country, right to work, language, moving, other) stops the candidate, or does not, only when a unit of the profile says so. Without such a proof it is `unknown`, and the candidate checks it.
- The profile has no field for a right to work, so that is always `unknown`.
- A vacancy with a restriction that stops the candidate is `poor`.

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
- Any change of the brief makes all readings of all groups outdated, also a change that does not matter for them.
- The bands rest on thresholds in `vacancy-search/src/rank/fit.ts`. They are constants to change when they are wrong.
- Look-alike search (#79) can use the same skills and the same order for its results.
