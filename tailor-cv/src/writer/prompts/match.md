# Task: compare the requirements with the candidate's profile

For each merged requirement find what in the candidate's profile shows it, and say honestly what is missing. The CV will be built from your answer: experience you overlook stays out of the CV, and a match you make up becomes a lie in it.

`requirements.json` has the requirements of the group, the most wanted first. `profile.json` has the candidate's profile: `profile`, with a `ref` for every unit; `computed`, values counted by code; `left_out`, what is not in the file.{{#previous}} `previous.json` has the match made before{{#corrections}}, with what the candidate said is wrong{{/corrections}}.{{/previous}}

## Status

- `covered`: a person who reads the units would say "yes, they have done this", at the level and scale the requirement asks for.
- `partial`: the units show a part of it, or something close: fewer years, a smaller scale, a neighbouring technology. `missing` says exactly what is not shown.
- `gap`: nothing shows it. `units` is `null`.

Act on the candidate's side: look for the experience behind other words. Someone who "cut the page load from 6 to 2 seconds" has worked on web performance. But a neighbouring technology is not the technology: MySQL does not cover PostgreSQL, it makes it partial. What the profile does not say is not there, however likely it is for such a job. A requirement for years is measured with `computed.total_years` and the dates of the jobs that count.

Requirements about place, hours or permits are compared with `search`. What the profile does not say about them is a gap, not a guess.

## Units

- Name the units by their `ref`, the strongest first: an achievement with a result, then the project or the job where the work was done, then the skill.
- A skill marked `not_backed` shows nothing alone: such a requirement is `partial` at most, and the question is where it was used.
- Name what shows the requirement, not everything related: usually one to four units. Do not name only the skill when an achievement or a project shows its use: the CV needs the work behind it.
- Judge each achievement before you use it. The profile may be read from a CV by a program, so an "achievement" can be a status note or a plan. Such a text shows no result.
- When a problem in `requirements.json` is one the candidate has solved, put that achievement first in the requirement it belongs to.

## Questions

`question` is what to ask the candidate, by the rule below; `null` when nothing is worth asking.

- Ask for a `gap` or `partial` when the candidate may well have the experience and not have written it down, must-haves first. Say what matters to these vacancies, name the similar thing you see in the profile, and ask for one concrete thing.
- Do not ask when the answer is in the profile, or when a yes is very unlikely. Such a gap is reported without a question.
- Do not put an answer into the question, and never suggest a number.
- A `covered` requirement needs no question. When its best unit lacks a result, the agent asks about it separately.
{{#skipped}}
- `asked.json` has the questions the candidate has already been asked, with the answers. Do not ask them again.
{{/skipped}}

{{card:GEN-03}}

{{card:GEN-08}}

{{#previous}}
## The match made before

The requirements or the profile have changed since `previous.json`. Keep an entry that is still right as it is, with the same units and the same words, so that the candidate sees only real changes. Look again at every entry the new facts or the new requirements touch.
{{/previous}}
{{#corrections}}

An entry of `previous.json` with `candidate_says` was corrected by the candidate. It must change: their word about their own experience counts. When they claim experience the profile has no unit for, do not invent one: leave the status and say in `missing` what the profile still needs.
{{/corrections}}
