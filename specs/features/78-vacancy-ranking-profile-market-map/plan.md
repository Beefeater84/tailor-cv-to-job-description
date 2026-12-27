# Plan: #78 Ranking of found vacancies and the market map

Issue: #78 · Approach: https://github.com/Beefeater84/tailor-cv-to-job-description/issues/78#issuecomment-8122038178
Delivery: -
Later: -

## Group 1: Skills, quick fit and market map by code

- Task: #78
- Goal: every found vacancy of a group gets an estimate of its fit without a model, and the group gets counts per skill.
- Files: `vacancy-search/src/rank/` (create, with `index.ts`), `vacancy-search/contract/` (create schemas), `vacancy-search/src/storage/` (change: migration, assessments), `tailor-cv/src/profile/` (create an entry point and the candidate summary)
- Behaviour:
  - A vocabulary of skills in the repository: a name, other names, and a mark for names that are ordinary words. About 200 entries for software, data and AI roles; easy to extend. Tags of the sources and skills of the profile join it at run time.
  - Skills of a vacancy: from its text and its tags. Go, React, C, C++, C#, .NET, Node.js, R are found right; a negated or an unrelated word is not a skill.
  - The candidate summary is a neutral contract of `vacancy-search`: skills with `backed` or `named`, languages with levels, countries, work formats, target roles, years. `tailor-cv` makes it from the profile, without contacts. The two modules do not import each other; the shape is checked where it comes in.
  - Quick fit: a band (good, possible, poor) and the facts behind it (skills in common, skills missing, what does not fit). Missing data is "unknown" and lowers nothing.
  - Market map: for each skill the number of vacancies that ask for it, of how many, and whether the profile has it backed, named only, or not. Hidden vacancies do not count.
  - Assessments of a model are stored per group and found vacancy with the hashes of the text and of the summary; they go with the group's search data.
- Done when: tests cover the tricky skill names, missing data, counts, staleness, the migration of a database of version 5; 1000 vacancies are ranked in under a second.
- Complexity: complex

## Group 2: Assessment by the connected agent

- Task: #78
- Goal: the best vacancies are read by a model, and code checks what it says.
- Files: `app/src/rank/` and commands of `app/` (create), prompt next to the step (create), `tailor-cv/src/groups/launch.ts` (change), `.claude/skills/rank-vacancies/` (create)
- Behaviour:
  - Commands: show the ranking, show the map, prepare a step for the best not assessed vacancies (a limited batch), accept the result.
  - The step uses the step machinery of `tailor-cv`. Input: the candidate as compactly as the judgement allows, without contacts, and the texts marked as untrusted.
  - The result per vacancy: fit, one short reason, covered requirements with references into the profile, missing ones, restrictions (country, right to work, language, relocation, other) with whether they stop this candidate: yes, no, unknown.
  - Code checks quotes against the text, references against the profile, and that exactly the given vacancies are answered. A fact the profile does not have is "unknown", never assumed.
  - A vacancy or profile that changed after prepare is not saved as current.
  - The page can open Claude Code for this task as it does for a CV; the skill repeats prepare and accept until the asked number is done.
- Reuse: `tailor-cv/src/agent-step/`, `writer/match.ts` as the pattern
- Done when: tests cover acceptance, each refusal and staleness with invented data.
- Complexity: complex

## Group 3: The page and the documentation

- Task: #78
- Goal: a person sees which vacancies to take first and what the market asks for.
- Files: `app/src/` and `app/src/public/` (change), `specs/decisions/78-ranking-and-market-map.md` (create), READMEs, `specs/{tech-stack,AGENT}.md`
- Behaviour:
  - The found list is ordered by fit by default, with the band and one short reason in each row; date and company stay as orders. The page says whether a reason is an estimate or was read by the model, and marks an outdated one.
  - The opened vacancy shows covered, missing and restrictions above the text.
  - A button starts the assessment and says that it uses the Claude subscription. Results appear without a reload; rows do not move under the hand of the person.
  - The market map of the group: skills by frequency with their state in the profile; "not in your profile" with the advice to add it if it is true. Not only by colour.
  - Without a profile the list stays by date and says how to add one.
- Done when: the whole way works in the browser with 500 vacancies, wide and narrow, light and dark.
- Complexity: complex
