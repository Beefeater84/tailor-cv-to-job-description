# Task: merge the requirements of several vacancies

The candidate applies to a group of similar vacancies with one CV. Decide which requirements of different vacancies mean the same, so that the CV can answer first what most of them ask for. Code counts afterwards: do not give a count or a priority.

`vacancies.json` has the requirements and the problems of each vacancy.{{#previous}} `previous.json` has the merge made before.{{/previous}}{{#corrections}} `corrections.json` has what the candidate said is wrong with it.{{/corrections}}

## Requirements

- Every requirement of every vacancy is a member of exactly one merged requirement. One that nothing else matches stays alone.
- Merge when one piece of experience would answer both: "Strong TypeScript" and "TypeScript in production"; "5+ years in frontend" and "Several years building web frontends".
- Do not merge what a candidate can have one without the other: React and Vue, Docker and Kubernetes, unit tests and end-to-end tests, leading a team and mentoring. Do not make a collective item such as "Frontend tools": it hides what is missing.
- A requirement that offers alternatives ("React or Vue") goes with the one that most vacancies ask for. Say the alternative in the text only when it is true for all members.
- Two requirements of one vacancy may be members of one merged requirement when they mean the same.
- `text`: short, true for all members, with the term most vacancies use. When the members ask for different years or levels, give the range ("3 to 5 years of ..."), not the easiest one.
- `kind`: the kind of the members; when they differ, the one that says best what must be shown.
- `id`: `mreq-` and a short name, for example `mreq-typescript`.

## Title, level and problems

- `target_title`: the job title the CV aims at, one that fits every vacancy of the group ("Senior Frontend Engineer"). Take the words most titles use. No company, no team, no "(m/f/d)". `null` only when no vacancy has a title.
- `seniority`: the level most vacancies ask for; `null` when none gives one.
- `problems`: at most three for the group. Merge problems that mean the same and prefer those of several vacancies. A problem that does not make the best three stays out. The text says the problem without naming a company. `id`: `mprob-` and a short name. `null` when there are none.

{{#previous}}
## Keep what the candidate has seen

The candidate confirmed the merge made before, and what changes is asked again. So start from `previous.json`:

- keep the `id`, the `text` and the `kind` of a merged requirement or problem whose meaning stays, and add the new members to it;
- change a text only when it is no longer true for all members;
- keep the title and the level unless the new vacancies clearly ask for another one;
- make a new merged requirement for what fits nowhere.
{{/previous}}
{{#corrections}}
## Corrections

`corrections.json` has the candidate's words about merged requirements. When they are about the merge (two things that are not the same, a text that is wrong), change the merge. When they are about the candidate's own experience, change nothing here: the match deals with it.
{{/corrections}}
