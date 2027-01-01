# Validator and humanizer: what is judged again, how repairs end, and where ADR 43 is filled in

Status: accepted
Date: 2026-12-25
Issue: Validator and humanizer: implementation (#59)
Affects: ADR `43-validator-checks-and-score.md` (filled in and narrowed), ADR `58-writer-prompts-selection-and-revision.md` (findings can name other places); groups page (#60); `tailor-cv`

## Context

ADR 43 decided the results, the score, who runs which check and the order of the repairs. Open were: how a verdict is kept after an edit, how the loops end, what an edit of the humanizer may be, and the exact places of some rules.

## Decision

### Steps

- `cv:check` makes the check. Code does its part; a work folder for the agent holds only the checks without a valid verdict. When there is none, code writes `report.json` alone. The judge runs in a context that has not written the CV: in Claude Code, a subagent that gets the work folder only.
- `nextStep` knows the order: `check`, `rewrite`, `humanize`, `pdf`, `blocked`, `done`. The skill and the page have none of their own.
- `report.json` keeps the verdicts, the rounds, the edits that wait for a check and the findings nobody could fix. It is stale when `cv.json`, the PDF or the recorded questions change.

### Which verdicts are kept

- A verdict holds while its text, its cited units, the card and the inputs of the CV are the same, wherever the text stands.
- The agent never gives `partial`: it says that a keyword is there in another form (`pass`), and code makes it `partial` with the exact word to add (#96).
- For a check whether something is there (GEN-09 keyword, GEN-12 context, GEN-13, SUM-02), a `pass` holds while its quote stands in the CV, and `not_applicable` holds in any case.
- When the candidate is asked more questions, only `not_asked` and `missing_fact` are judged again.

### How the repairs end

- Two returns to the writer, two runs of the humanizer. A round that changes nothing ends its loop.
- After the humanizer nothing goes back to the writer: an edit that breaks a rule or a fact is taken back, and listed in `reverted`. A new failure about a text that was not edited stays in the report.
- The one return after the PDF starts both counters again. It also carries the excess over the page limit, as a finding with the rule `PAGE-LIMIT`, which is no card and not in the score.
- "A fact is missing" from the writer or the humanizer turns a `fail` into `not_asked` or `missing_fact`, only for rules where a repair can need a fact, and never for a text that is not backed, a title, or a failure where code has seen the fact in the profile. One answer is about one finding.
- A change the candidate asks for starts all counters again; a wish that changes nothing does not.
- `blocked` is an end state for the candidate: give the fact, or ask for another line.

### The humanizer

- It gets texts with neutral ids, the style cards and the style findings (`tailor-cv/src/humanizer/`). It may change only a text with a finding, and code refuses an edit that changes a number or drops a term of the vacancies or a name of the profile.

### Numbers

- Code fails a number that no cited unit gives. A number the unit says in words ("two million", "third", "doubled") or in another notation ("40k") is given. Allowed besides: the total years, a year more when a date is known only as a year, and the count of the jobs or projects the text cites.
- Digits with any unit behind them are a number ("900rps"), not one digit in a name ("5G", "2FA").
- A number word in the CV ("six teams") is left to the judge.

### Places that differ from the table of ADR 43

| Rule | Now | Why |
|---|---|---|
| EXP-01 | code alone | nothing in it needs reading for meaning: company, titles and dates are copied facts |
| STYLE-04 | place by text, not by term | code cannot list the terms, and a share needs a known number of places |
| GEN-12 | places: a term in a line, a must-have requirement, a text | the three tests of the card |
| GEN-09 | keywords, and one test of the whole CV for lines that are piles of keywords | the second half of the Check |
| EDU-01, SKILL-01, SUM-02, EXP-03, EXP-04 | the agent is asked only when code cannot decide | fewer verdicts, the same result |

An override by `refs` is applied by code. One without `refs` is offered to the judge at the places of its rule, and the verdict must name the decision.

## Consequences

- A change of the profile or of a vacancy makes a new CV, and with it a new report without the old verdicts.
- With the invented example a full check has about 60 verdicts. After an edit of one bullet about 15 are left.
- `thresholds.json` got `smallest_font_pt` (6) for GEN-11.
- The contract of `cv.json` still accepts a text that is not backed, so that it can be reported. Only `nextStep` keeps such a CV from the PDF.
- The first values of ADR 43 are not tried on real CVs yet.
