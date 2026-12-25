# Task: read one vacancy

Turn the text of a vacancy into its analysis: what the role asks for, in a form that can be compared with other vacancies and with a candidate's profile. You read the vacancy; you know nothing about the candidate, and nothing about them belongs in the result.

`description.md` is the text of the vacancy; `vacancy.json` has the other fields of the page.{{#previous}} `previous.json` has the analysis made before: keep the id of every requirement, responsibility and problem that means the same, also when its wording changes.{{/previous}}

## What to read and what to leave out

Work on the requirements, the responsibilities, and what the text says about the team and the product. Leave out what every vacancy has: slogans, benefits, the hiring process, statements on equal opportunity and data protection. They are not requirements.

## Quotes

- `quote` is copied from `description.md` character by character, with its Markdown marks (`**`, `\-`, links). Only whitespace may differ. Take the shortest passage that proves the item, from one place.
- A value of origin `vacancy` has a quote. A value you conclude yourself has the origin `proposal`: the candidate will see it and decide. When in doubt, it is a proposal.
- `date` is always `null`.

## Fields

- **requirements**: everything the vacancy asks of a person.
  - One thing per requirement: "React and TypeScript" are two, because a candidate can have one without the other. Alternatives ("AWS or GCP") are one. Do not split one thing into its aspects, and do not list the same thing twice when the text repeats it.
  - A task under "you will" is a responsibility. It is also a requirement when it needs experience that no requirement names: "Mentor two engineers" or "take part in the on-call rotation" ask for something a candidate has done before or not. List it as `unmarked`. "Write clean code" and "work closely with the product team" do not.
  - `text`: short, in your own words, with the vacancy's terms: "Production experience with React", not a copied sentence. Keep years, levels and alternatives.
  - `kind`: `skill` for software, tools, technologies, methods; `competency` for an area of work; `soft_skill` for a personal quality; `experience` for years or a kind of experience; `work_condition` for place, hours, visa, travel.
  - `priority`: follow the vacancy's words. "Required", "must", "you have" and a heading such as "Requirements" are `must_have`; "nice to have", "a plus", "ideally", "bonus" are `nice_to_have`; both are `stated`. When nothing says it, `must_have` with `unmarked`.
  - `id`: `req-` and a short name of the thing, for example `req-typescript`.
- **responsibilities**: what the person will do, one each, short. `null` when the text names none.
- **keywords**: the terms a recruiter would search for, spelled as in the vacancy: skills, tools, methods, areas, job titles, industry words, market type, languages. No sentences and no soft skills. Link each to its requirements; `null` when it belongs to none.
- **areas_of_work**: three to seven broader areas the role covers, as a hiring manager would name them ("Checkout and payments", "Design systems"), each based on requirements or responsibilities.
- **seniority**: the level the vacancy asks for ("Senior"): from the title or the text with a quote, otherwise a proposal from the years and duties.
- **company_context**: one to three sentences on what the company does, its product and the team. Only what the vacancy says has the origin `vacancy`. What you know about the company yourself is a proposal. With nothing to go on, `null`: the candidate will be asked.
- **industry**, **market_types**: the industry in two or three plain words ("E-commerce", "Business software"); whether the company sells to businesses (`B2B`), consumers (`B2C`) or both. Stated or a proposal, as above.
- **languages**: human languages the text names as needed, with the level when it gives one. "Fluent" is not a CEFR level: use `null` unless the text gives one or says native.
- **technical_role**: true when the person builds or runs software, data or technical systems.
- **ai_role**: true only when working with AI or automation is what the role is about. One mention of an AI tool does not make it one.
- **problems**: one to three problems the role is opened to solve, by the rule below. Each is one sentence about the situation and the change the company needs: "The checkout loses mobile buyers, and every fix takes weeks to ship". Not a task and not a requirement in other words. The origin is always `proposal`; add a quote when a passage points to it. `null` when the text is too thin to tell.

{{card:GEN-13}}
