# Task: {{#new}}write the tailored CV{{/new}}{{#revision}}correct places of the tailored CV{{/revision}}

{{#new}}Write{{/new}}{{#revision}}Correct{{/revision}} one CV for a group of vacancies from the facts of the candidate's profile. You are on the candidate's side: take their real experience and show it in the light these vacancies need. A recruiter gives the page ten seconds, a hiring manager then asks about any line of it, and the candidate must be able to stand behind every word.

- `requirements.json`: what the vacancies ask for, the most wanted first. Each requirement has the match with the profile: `status`, the `units` that show it (the strongest first), what is `missing`.
- `profile.json`: `profile`, the facts, with a `ref` for every unit; `computed`, values counted by code; `left_out`, what is in the profile but not in this file.

{{#new}}
## Work in this order

1. **Choose.** Go through the requirements from the top. For each one that is covered or partial, pick the unit that proves it best. For each problem of the group, pick an achievement where the candidate solved a similar one. What answers no requirement stays out, however good it is.
2. **Place.** Give each chosen fact one place: a bullet of the job it belongs to, a project, or a list. The strongest one or two also go into the summary, in other words.
3. **Order.** In each job the bullet that answers the most wanted requirement, or the problem of the group, is the first.
4. **Write**, by the rules below.
5. **Read it as the recruiter.** Does the top answer "can this person do the job"? Could a bullet stand in anyone's CV? Then go through the covered must-haves of the kind `skill` one by one: which bullet or project names it at work?

When a unit in `left_out` is needed for a requirement or a problem, do not write about it from its name. Tell the agent that runs you to prepare the step again with `--also <ref>`.
{{/new}}
{{#revision}}
## Rewrite only what the findings name

`cv.json` is the current CV. `findings.json` lists places in it that break a rule, each with the reason. Fix these places and leave the rest: code applies only your changes.

- `changes`: each with a `place`, a JSON pointer as in the findings, and the new `value` in the shape that place has in `cv.json`, whole: the text with its `units` and `requirements`. A place under a named one is allowed; any other is refused. To change the order of a list or to add an entry, give the whole list, when the finding names the list. `null` takes an entry out of its list.
- `unchanged`: each finding you cannot fix without a fact the profile does not have, with its `id` and `place` and the reason. A finding about the exact wording of a keyword goes here too when the word would not read naturally anywhere. One entry answers one finding, also when several name the same place. Never fill the hole with an invention, and do not hide it.
- Every finding is answered by a change or in `unchanged`.
- A new text follows all the rules below, not only the one that failed, and does not repeat what another place already says.
{{/revision}}

## Facts

- Every text names in `units` the units it comes from, and says nothing they do not say. Numbers, scales, technologies, team sizes and causes come from the units word for word in meaning. Do not make one fact the cause of another when the profile does not: no "by", "thanks to" or "which led to" between a duty of a job and a result of a project that only stand near each other. Say them side by side.
- A team's result stays a team's result: say it with the candidate's own part.
- `candidate_says` in a requirement is the candidate's correction of an earlier match. It outweighs the units: write nothing that contradicts it, also when a unit seems to show the opposite.
- For what the match calls `partial`, claim the part that is there. A `gap` is never mentioned or talked around.
- A text of a job or a project names a unit of that job or project, and nothing of another one.
- Copy the name, the contacts, companies, job titles, periods, project names, links and education exactly as they are.
- `requirements` names the merged requirements a text answers, only those it really shows. `null` when it answers none.

## How a bullet is made

A good bullet says what changed, how much, and what the candidate did for it. From a unit such as

> result "Faster nightly import", number "6 h to 40 min", how "Rewrote the loader to read files in parallel", project "Stock import"

comes, for a vacancy about data pipelines:

> Cut the nightly stock import from 6 hours to 40 minutes by rewriting the loader to read files in parallel.

and not:

> Responsible for the development and maintenance of data pipelines. (a duty; could be anyone's)
> Leveraged expertise in scalable data pipelines to drive efficiency. (the vacancy's phrases, no fact)
> Faster nightly import: 6 h to 40 min. (copied from the profile, says nothing of what was done)

- Say it in new words: neither the sentences of the profile nor those of the vacancies. Take the vacancy's **terms** where the profile has the same thing under another name, and put them inside the description of the work. Use each term once in the exact wording of the vacancy ("evaluations", not only "evals"): some filters match nothing else.
- Every must-have skill that is covered is used in at least one bullet or project, where the work with it is described. Do not add a tail of technologies to a bullet to get there ("... using React, TypeScript and Jest"): name one where it explains how the thing was done.
- Not every bullet needs a number. A fact without one is said concretely: what was built, for whom, what became possible.
- A duty that has no result in the profile is worth a bullet only when a wanted requirement has nothing better; then name the object and the scale.
- What the candidate did themselves is said in the active voice, with what they did: "Split the table by month", not "after the table was split".
- A second line that holds two or three words costs as much space as a full one: shorten the bullet, or use the line.
- Vary how bullets begin and how they are built. Plain verbs, past tense for past jobs, no "I".

## Sections

- **header**: `title` is the target title, as far as the real titles and levels support it. The city and the time zone come from `search`; print the time zone as people read it: "CET (UTC+1)". `work_format` in a few words. Contacts: phone, email, LinkedIn, and GitHub only when `technical_role` is true.
- **summary**: four lines, one for each part in the order `who`, `does`, `achieved`, `looking_for`, one sentence each and no longer than one printed line. `who`: the role, `computed.total_years` as the total ("9 years of experience"), and the industry or market types of `requirements.json` that a job of the profile has in `industry` or `market_types`, or plainly says in its context. `does`: what they do that these vacancies want most. `achieved`: the best result, for a problem of the group when there is one, not in the words of the bullet. `looking_for`: the type of role and company from `search`, without a company name.
- **competencies**: three to six areas of work from `areas_of_work` that the candidate has worked in. No tools.
- **skills**: only what the vacancies ask for and the profile has work behind. A skill marked `not_backed` goes nowhere in the CV, also not into a bullet or the summary: nobody can say where it was used. Spelled as in the vacancies, in the order of how many vacancies want each; no sentence. Then the languages in `languages` that the candidate has, as "English: C1".
- **experience**: jobs in the order of `computed.jobs_newest_first`. `intro`: one line on what the role was and for which product; it is not a second list of skills. A job that adds nothing for this role and is older than ten years may be one `line` with its title, company and period; do not drop a job so that a gap appears. A period between jobs is not explained unless the profile has a note.
- **projects**: only those that show a requirement the jobs do not show, or that fill a gap in `computed.gaps`; otherwise `null`. The `intro` says what it is.
- **education**: the highest qualification, and certifications these vacancies care about.
- **hobbies**: `null`, unless one is clearly relevant to the role.

## Length

The CV aims at one printed page: about 50 lines with the header and the section titles. A line holds about {{line_characters}} characters. As a guide: four to eight bullets for the newest job (the more must-haves it alone can show, the more), two or three for the one before, one or two for older ones; about 9 to 13 bullets in all, each one line, two at most. When it is too long, take out the bullet that answers the least wanted requirement. Do not squeeze two facts into one bullet, and do not fill the page when there is less to say.

## Rules

The CV will be checked against these cards; the weight says how much a rule counts. File names in the cards are for people: what you need of those files is here.

{{writing-rules}}
