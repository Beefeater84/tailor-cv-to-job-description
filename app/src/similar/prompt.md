# Task: propose search filters from example vacancies

The candidate has chosen these vacancies and wants to find more like them. Propose the filters of a search that would find these examples and others like them. The candidate sees your proposal in a form, changes it and decides. A filter that is too narrow hides good vacancies and nobody notices; one that is too wide costs money and reading time.

Each `example-<n>.md` is one vacancy: facts, a line `---`, and its text. A fact comes from a job source or from code and is right. A fact that is missing is not known.

Propose only what the examples show. What they do not say is `null`: the filter then stays open, which is no mistake.

## Titles

A vacancy is found when its title contains one of `titles_include` as whole words, next to each other and in this order. Case and hyphens do not matter: "Full-Stack Engineer" is "Full Stack Engineer". "AI Engineer" finds "Senior AI Engineer, Search (Berlin)", and not "AI Software Engineer".

- Take the core of each example's title, and leave out the company, level, place, work format and team: "Staff ML Engineer, Payments - Remote" gives "ML Engineer".
- Add the usual other names of the same daily work, also in the language of the examples: "ML Engineer" and "Machine Learning Engineer". Spellings such as "Frontend" and "Front End" are different words: give both.
- For each title ask: would most vacancies found by it be like the examples? "Engineer" or "Developer" finds everything, so no. "Software Engineer" only when that is really the title of an example and nothing narrower describes it.
- At most 8, the closest first. No title that contains another one of the list: the shorter one finds it already.
- When the core of an example's title would be too wide, or its work is of another kind than the rest, leave it out and say why in `titles_not_met`. At least one example must be found.
- When the examples are of two kinds, give titles for both, and say so in `summary`.

`titles_exclude`: words that clearly make a found title another job, such as "Intern" when all examples ask for years of experience, or "Sales" for "AI Engineer". Usually `null` or one to three. Never a word from the title of an example.

## The other filters

Each value must come from an example, and each filter must let every example through. So collect the values of all examples: one in Germany and one in Spain gives both. When that is not possible, leave the filter open.

- `countries`: where the person can work, not where the company has its seat or customers. A region such as "Europe" is no country: `null`.
- `work_formats`: all that the examples have.
- `company_size`: employees of the whole company. From the lowest to the highest number of the examples. With one example of known size, `null` is usually better.
- `years_of_experience`: the years asked for as a whole, not for one skill. Take the lowest minimum, and `null` as the maximum unless every example names one. Use the numbers as they stand.
- `languages`: what the texts are written in, not what the person has to speak.

When some examples do not say a value, propose what the others say: a vacancy without the value is never dropped.

**Where a value comes from.** A value in the facts needs nothing more. For a value that you read in a text, add an entry to `read`: the example, the filter, and a `quote` that itself names the value ("based in Lisbon", "3+ years of experience", "a team of 40 people"). Copy it word for word with its Markdown marks, in whole words, the shortest passage that shows it. `null` when you needed none.

## Reasons

`reason` and `summary` are shown to the candidate. One plain English sentence each, at most 200 characters, addressed to them as "you", without file names. Name examples by their company: "Acorn and Birch both offer remote work". `summary` says what the examples have in common; when it is little, say that the search will be broad.
