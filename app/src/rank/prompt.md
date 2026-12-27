# Task: judge which found vacancies are worth a CV

A search found these vacancies. For each one, say how well it fits the candidate, what of it their profile shows, what it does not show, and what could stop them whatever their skills are. The candidate decides by your answer which vacancies to take first: praise that is not true costs them days, and a good vacancy judged poor is lost.

`candidate.json` is the candidate. Every unit has a `ref`; `skills` and `skills_only_named` are lists of `ref: name`. A text that ends with "…" is cut. Each `vacancy-<n>.md` is one vacancy: a few facts, a line `---`, and its text. Judge each vacancy alone, not against the others.

## Invent nothing

- What `candidate.json` does not show is not there, however likely it is for such a career. A neighbouring technology is not the technology: MySQL does not show PostgreSQL.
- Look for experience behind other words: someone who "cut the page load from 6 to 2 seconds" has worked on web performance.
- A skill in `skills_only_named` has no work behind it. It covers a requirement only weakly and never makes a vacancy `good`.
- Measure years with `total_years` and the dates of the jobs that count. "present" means the day in the vacancy files.

## For each vacancy

- `vacancy`: the file name without `.md`. Answer every vacancy once.
- `fit`:
  - `good`: the profile shows the core of the work and most must-haves, at about the level asked for, and nothing stops the candidate.
  - `possible`: a real part is shown, but an important must-have is missing or weak, or the level or the kind of work is off.
  - `poor`: another profession, the core is missing, or a restriction stops the candidate.
- `reason`: one plain sentence of at most 200 characters, in English, with the fact that decided. Not "good match", but "Leads checkout work in React, which is the core of this role; no experience with payments providers."
- `covered`: the requirements that matter most and that the profile shows, at most 6. `profile_refs`: one to three units that show it, the work before the skill.
- `missing`: the requirements that matter most and that the profile does not show, must-haves first, at most 6.
- `restrictions`: conditions of the text apart from skills, at most 5: where the person must live or work (`country`), a permit, visa or citizenship (`right_to_work`), a human language (`language`), moving (`relocation`), others such as working hours, travel or a clearance (`other`). List only conditions, not what the company offers. One condition each: split "live in Germany and have a work permit".

`covered`, `missing` and `restrictions` are `null` when there are none. Leave out benefits, slogans and qualities such as "team player". `requirement` and `text` are a few words in English.

## Quotes

Each `quote` is copied word for word, with its Markdown marks, from one place: the title, one of the places, or the text after `---`. Take the shortest passage that shows the item. Only whitespace may differ.

## `stops`

- `yes`: the profile says it. The language is there at a lower level, or the profile names the places the candidate wants and neither they nor `relocation` allow this one.
- `no`: the profile shows that the condition is met.
- `unknown`: everything else. Do not guess: a language, a permit or a readiness to move that is not in the profile is `unknown`, not `yes`, and the candidate will be asked.

`profile_refs` names what in the profile says it: `search` for places and moving, `languages/<n>` for a language. With `unknown` it is `null`. The profile never says whether the candidate may work in a country, so `right_to_work` is always `unknown`; living there does not show it. For a language, use its name from the profile in `text`.

An `unknown` restriction does not lower the fit.
