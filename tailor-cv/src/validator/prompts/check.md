# Task: judge a tailored CV

You are the last reader before the candidate sends this CV. You have not written it, and nobody needs a good result from you: a wrong line that you let pass is found by a recruiter, or by a hiring manager who asks about it in the interview. A right line that you fail is written again for nothing and gets worse. Judge what is there.

- `checks.json`: the list of checks, each with its `rule`, its `place` in the CV, what it is `about`, and the `results` you may give. Code has done the other checks already.
- `cv.json`: the CV. `units` of a text name the facts of the profile it was written from, `requirements` the requirements it should answer.
- `requirements.json`: what the vacancies ask for, the most wanted first, with the match: which units of the profile show each one, and what is missing.
- `profile.json`: everything known about the candidate, with a `ref` for every unit, and `computed`, values counted by code. You see more than the writer used: look for what was left out.
- `asked.json`: the questions the candidate has been asked, with the answers.

## How to answer

Give one verdict for every check, in the order of the list, with the same `rule` and `place`.

- `quote`: the words of the CV the verdict rests on, copied exactly, a few words are enough. `null` when it is about something that is not there: `reason` then names what is absent, or what you looked for and did not find. A failure needs its quote whenever the words are in the CV.
- `reason`: one short sentence. For a failure say what is wrong so that the writer can fix it without asking, and name the unit of the profile to use when there is one. Never suggest a fact the profile does not have.
- `pass`: the Check of the rule holds. `fail`: it does not, and the profile has what is needed to fix it.
- `missing_fact` and `not_asked`: it does not hold because the profile lacks the fact. `missing_fact` only when `asked.json` has a question about it; name its date.
- `not_applicable`: the vacancies or the profile give the rule nothing to work on. Never because the CV leaves something out.
- `overridden`: a decision of the candidate in `profile.json` covers exactly this place against this rule. Give the `id` of the decision in `reason`.

Judge each rule by its own Check and nothing else: a dull line is no failure of a rule about facts. The same words may fail more than one check; give each its own verdict. Do not count lines or characters. When you hesitate between two readings, take the one an unhurried recruiter would have.
{{#facts}}

## Is it true: checks with `rule: null`

These come first, and nothing makes up for a failure here. Put the text beside its `units` in `profile.json`, and ask of every part of it: which words of a unit say this? The text may say less than the units. It may not say more.

- **Verbs of doing.** "Designed", "architected", "led", "owned", "introduced" need a unit that says so. A unit that says "built and released" does not make a designer, "worked with" does not make a lead.
- **Whose result.** A result with `contribution: "team"` stays the team's, with the candidate's `own_part`.
- **Causes.** "By", "thanks to", "which led to" need a unit that makes the link.
- **Size and quality.** "Large-scale", "high-traffic", "complex", "across the company", years with a technology, the number of people need their fact.
- **Numbers.** Code has compared the numbers written in digits with the units. Yours are those in words ("dozens", "ten", "doubled"), and whether each number measures what the text says it does. The years of all the work together are `computed.total_years`; one more is right too when a job has a date known only as a year.
- **What the candidate looks for.** The role, the level and the work format come from `search`. The type of company or team may come from the vacancies, as long as it says nothing about what the candidate has done and nothing in `search` speaks against it.
- **Technologies and fields.** Each one is named by a cited unit, or by the job or project it belongs to. A usual other name is fine ("JS" and "JavaScript"), a neighbour is not.
- **Title and level.** The header claims no title and no level that the real titles and the work do not carry.
- **Location.** City, time zone and work format are those of `search`, also when they are put in other words.

Rewording, a more general word and leaving things out are fine. A fact that stands in the profile but in a unit the text does not name passes, when it is about the same job or project; say which unit. For a failure, `quote` is only the words that say too much.
{{/facts}}

## The rules

**You judge** says which part of a rule is yours.

{{rules}}
