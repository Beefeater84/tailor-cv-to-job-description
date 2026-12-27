# Plan: #79 Look-alike search from example vacancies

Issue: #79 · Approach: https://github.com/Beefeater84/tailor-cv-to-job-description/issues/79#issuecomment-8123934657
Delivery: -
Later: -

The examples are the vacancies of the group. There is no second place for them.

## Group 1: Similarity and the proposal of filters

- Task: #79
- Goal: code says how similar each found vacancy is to the vacancies of the group, and the connected agent proposes filters from them.
- Files: `vacancy-search/src/rank/` (similarity), `vacancy-search/src/run/`, `src/storage/` and `contract/` (the proposal, the source of kind `examples`), `app/src/similar/` with commands (create), `tailor-cv/src/groups/launch.ts` (change), `.claude/skills/similar-vacancies/` (create)
- Behaviour:
  - Similarity by code: common skills, rare ones in the found list weigh more, general ones little; title, seniority, work format. For each found vacancy: a band (very similar, similar, little in common), the example it is closest to, and what they share. Too little text to compare is "unknown", not "little".
  - A vacancy is compared with each example, and the closest one counts: a group may have two kinds of examples.
  - The examples themselves, also under another address or joined as the same vacancy, are not listed as similar to themselves.
  - Final order "most similar first": the band of similarity, then the final order of the ranking (ADR 78). What the profile rules out for certain (read as poor, or a country, language or format that does not suit) stands after the rest of its band.
  - The step: the agent reads 1 to 5 examples (more: the newest 5, and it says so) and proposes the filters of the contract with a short reason for each. Code checks the contract, that each title of an example is met by the proposed titles or its absence is explained, and that countries, format, size, years and language come from the examples or are left open. The limit and the age of postings are not proposed.
  - The accepted proposal is stored for the group with the examples it came from. It starts nothing and changes no filters. It is outdated when the examples change.
  - Saving filters that came from a proposal, also edited, records the source as kind `examples` with their ids; other filters stay kind `filters`. The existing reading and the price check work with both.
- Done when: tests cover the similarity, each refusal of the step, the outdated proposal, both kinds of source; a repeated search works as before; 1000 found vacancies against 5 examples take about a second.
- Complexity: complex

## Group 2: The page and the documentation

- Task: #79
- Goal: from the vacancies of a group the person gets editable filters and a list with the most similar ones first.
- Files: `app/src/`, `app/src/public/` (change), `specs/decisions/79-look-alike-search.md` (create), READMEs, `specs/{tech-stack,AGENT}.md`
- Behaviour:
  - A third way to fill a group next to filters and addresses: "Find similar to these vacancies", available from one vacancy on; it says that 3 to 5 similar ones work best.
  - The button opens Claude Code as the other two tasks do, and says so. The page follows and shows the proposal in the filter form, with its reasons, marked as a proposal that is not saved yet. Typed text of the person is never replaced without asking. "Save filters" and "Discard".
  - Examples that have little in common are named: the filters will be broad.
  - The order "Most similar first" is offered when the group has vacancies, and is chosen by itself when the filters came from examples. A row says what it shares and with which example, next to the fit, never mixed into one number.
  - Everything the page does now stays: the paid search only with the shown price, rows that do not move, waiting that ends.
- Done when: the whole way works in the browser, wide and narrow, light and dark, with 500 vacancies.
- Complexity: complex
