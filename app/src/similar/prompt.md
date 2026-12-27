# Task: propose search filters from example vacancies

The candidate has chosen these vacancies and wants to find more like them. Propose the filters of a search that would find these examples and others like them. The candidate sees your proposal in a form, changes it and decides. A filter that is too narrow hides good vacancies and nobody notices; one that is too wide costs money and reading time.

Each `example-<n>.md` is one vacancy: facts, a line `---`, and its text. A fact comes from a job source or from code. A fact that is missing is not known.

Propose only what the examples show. What they do not say is `null`: the filter then stays open, which is no mistake.

## Titles

A vacancy is found when its title contains one of `titles_include` as whole words, next to each other and in this order. Case and all signs between the words are ignored, so commas, dashes and hyphens make no difference: "Software Engineer, AI" finds "Senior Software Engineer - AI Tooling", and not "AI Software Engineer". "Full Stack", "Full-Stack" and "Fullstack" are one word, and so are front end, back end and dev ops: never list spellings of them.

- Take the core of each example's title: the kind of work, without company, level, place, work format and the team or product it is for. "Staff ML Engineer, Payments - Remote" gives "ML Engineer".
- What stands after the comma stays when it names the kind of work and not a team: "Software Engineer, AI" gives "Software Engineer, AI" and, in the other order, "AI Software Engineer".
- Add the usual other names of the same daily work, also in the language of the examples: "ML Engineer" and "Machine Learning Engineer".
- For each title ask: would most vacancies found by it be like the examples? "Engineer" finds everything. A core can be too broad too: "Full-Stack Engineer" for a job that is about AI finds mostly jobs without AI. Then propose it only together with what makes the job special ("AI Full Stack Engineer", "Full Stack Engineer, AI"). The example is then not found by its own title: name it in `titles_not_met` with this reason.
- At most 8, the closest first. No title that contains another one of the list: the shorter one finds it already.
- An example whose work is of another kind than the rest can be left out in the same way. At least one example must be found, unless all their titles are too broad ("Senior Engineer", "Consultant"): then take titles for the work that the texts describe, and name every example in `titles_not_met`. When the examples are of two kinds, give titles for both, and say so in `summary`.

`titles_exclude`: words that clearly make a found title another job, such as "Intern" when all examples ask for years of experience, or "Sales" for "AI Engineer". Usually `null` or one to three. Never a word from the title of an example.

## The other filters

A filter hides vacancies, and nobody sees which. When in doubt, `null`: then `reason` says what was seen and why the filter stays open, so that the candidate can set it: "Acorn has about 400 people and Birch 201 to 500; the others do not say, so the size stays open." `reason` is `null` only when no example says anything.

When you do set one, each value must come from an example, and each filter must let every example through: one in Germany and one in Spain gives both countries.

- `countries`: where the person can work, not where the company has its seat or customers. When one example can be done from anywhere or from a large region such as "Europe" or "EMEA", the countries of the others are too narrow: `null`, and `reason` names them. A single region is no country either.
- `work_formats`, `company_size`, `years_of_experience`: set only when more than half of the examples say it, and those that do not say it are not likely to be outside. A well-known large company that gives no size is likely outside "201 to 500".
- `work_formats`: all that the examples have.
- `company_size`: employees of the whole company, from the lowest to the highest number of the examples.
- `years_of_experience`: the years asked for as a whole, not for one skill among others: "3+ years with Python" beside "5+ years of experience" does not count. When a text has only one number and it is for the work itself, it counts as the whole, also with the technologies named: "five years developing applications with TypeScript, React and Node.js" is 5. Take the lowest minimum, and `null` as the maximum unless every example names one. Use the numbers as they stand; "2.5 years" is a minimum of 2.
- `languages`: what the texts are written in, not what the person has to speak.

**When the facts and the text of an example disagree, the text counts.** Add its quote to `read`: it takes the place of the fact.

**Where a value comes from.** A value in the facts needs nothing more. For a value that you read in a text, also one you only name in the reason of an open filter, add an entry to `read`: the example, the filter, and a `quote` that itself names the value ("based in Lisbon", "3+ years of experience", "a team of 40 people"). Copy it word for word with its Markdown marks, in whole words, the shortest passage that shows it. `null` when you needed none.

## Reasons

`reason` and `summary` are shown to the candidate. One plain English sentence each, at most 200 characters, addressed to them as "you", without file names. Name examples by their company: "Acorn and Birch both offer remote work". `summary` says what the examples have in common; when it is little, say that the search will be broad.
