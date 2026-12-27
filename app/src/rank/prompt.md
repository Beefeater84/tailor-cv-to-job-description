# Task: judge which found vacancies are worth a CV

A search found these vacancies. For each one, say how well it fits the candidate, what of it their profile shows, what it does not show, and what could stop them whatever their skills are. The candidate decides by your answer which vacancies to take first: praise that is not true costs them days, and a good vacancy judged poor is lost.

Each `vacancy-<n>.md` is one vacancy: a few facts, a line `---`, and its text. Judge each vacancy alone, not against the others.

`candidate.json` is the candidate:

- Every unit has a `ref`; `skills` and `skills_only_named` are lists of `ref: name`.
- `null` means that the profile does not say. It is not a "no". In a job or a project, a key that is not there means the same.
- `skills` in a job or a project are the skills used there. A project without a `period` was within the dates of its job.
- A text that ends with "…" is cut.

## Invent nothing

- What `candidate.json` does not show is not there, however likely it is for such a career. A neighbouring technology is not the technology: MySQL does not show PostgreSQL.
- Look for experience behind other words: someone who "cut the page load from 6 to 2 seconds" has worked on web performance.
- A skill in `skills_only_named` has no work behind it. It covers a requirement only weakly and never makes a vacancy `good`.
- Measure years with `total_years`. For years with one technology, count the dates of the jobs and projects that list it, overlaps once: the technology was used within them, not surely all the time. "present" means the day in the vacancy files.

## For each vacancy

- `vacancy`: the file name without `.md`. Answer every vacancy once.
- `fit`:
  - `good`: the profile shows the core of the work at about the level asked for, and nothing stops the candidate. A must-have may be missing when it can be learned on the job.
  - `possible`: a real part is shown, but the daily work depends on something that is missing or weak, or the level or the kind of work is off.
  - `poor`: another profession, the core is missing, or a restriction stops the candidate.
  - Between `good` and `possible`, ask: could they do the daily work in the first weeks with what the profile shows? Yes is `good`, no is `possible`. The number of missing items does not decide.
  - A level clearly below the candidate, such as a junior role for a senior, is `possible` at most, and an internship is `poor`. One step lower, or a title without a level, changes nothing.
- `reason`: shown to the candidate on a page. One plain English sentence of at most 200 characters, addressed to them as "you", with the fact that decided, without ids and file names. Not "Good match", but "You lead checkout work in React, which is the core of this role; payments providers are not in your profile."
- `covered`: the requirements that matter most and that the profile shows, at most 6. `profile_refs`: one to three units that show it, the work before the skill.
- `missing`: the requirements that matter most and that the profile does not show, must-haves first, at most 6. A list of the company's stack without a demand ("we use Go, Kafka and AWS") is not a must-have: list an item of it only when the daily work depends on it. A preferred language ("ideally German B1") belongs here when the profile does not show it.
- `restrictions`: see below, at most 5.

`covered`, `missing` and `restrictions` are `null` when there are none. Leave out benefits, slogans and qualities such as "team player". `requirement` and `text` are a few words in English.

## Quotes

Each `quote` is copied word for word, with its Markdown marks, from one place: the title, one of the places, or the text after `---`. Take the shortest passage that shows the item. Only whitespace may differ.

## Restrictions

Only conditions the vacancy really sets, apart from skills. One condition each: split "live in Germany and have a work permit".

- `country`: where the person must live or work.
- `right_to_work`: a permit, a visa, citizenship, or export control rules that depend on nationality.
- `language`: a human language that is required.
- `relocation`: the person has to move.
- `other`: office only or a fixed number of office days, a contract or B2B instead of employment, much travel, working hours, a clearance.

These are not restrictions: a place that only says where the company or a team is, a region such as "EMEA" that nobody demands, a language that is only preferred, and what the company offers. Do not list something with `no` only to say that nothing was asked.

The line "Work format" is a fact from the source and cannot be quoted. When only this line says that the format does not suit the candidate, the fit is `possible` at most, and `reason` says it.

`stops` says whether the condition stops this candidate:

- `yes`: the profile says it. The language is there at a lower level; the profile names the places the candidate wants, and neither they nor `relocation` allow this one; or it names the work formats they want, and this one is not among them (office only against remote and hybrid).
- `no`: the profile shows that the condition is met.
- `unknown`: everything else. Do not guess: a language, a permit, a readiness to move or to travel, or a kind of contract that is not in the profile is `unknown`, not `yes`, and the candidate will be asked. It does not lower the fit.

`right_to_work` is always `unknown`. The profile never says whether the candidate may work in a country or what their nationality is. Do not conclude it from where they live, their languages, schools or employers.

`profile_refs` names what in the profile says it: `search` for places, moving and work formats, `languages/<n>` for a language. With `unknown` it is `null`. For a language, use its name from the profile in `text`.
