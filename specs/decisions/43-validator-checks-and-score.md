# Validator: how the rules are checked and the CV is scored

Status: accepted
Date: 2026-12-25
Issue: Validator: check a tailored CV against the writing rules and score it (#43)
Affects: ADR `34-vacancy-groups-and-writer-pipeline.md` (narrowed); validator and humanizer implementation (#59), writer steps (#58), groups page (#60), PDF creator (#61); `tailor-cv`

## Context

Every rule card in `tailor-cv/rules/` and `tailor-cv/style/` has a Check and a Weight. Nothing said how a check is run, how the weights make one score, or what happens to a rule that cannot be checked or that the candidate overrode. The order of the steps and the retries are decided in ADR 34.

## Decision

### Result of a rule

A rule is checked as a whole or place by place. A place is a bullet, a job, a skill, a competency, a keyword, a problem or a text; the table below names it. Results are kept per place, with evidence: the place in the CV, the quoted text and a short reason.

| Result | Meaning | In the score |
|---|---|---|
| `pass` | the Check holds | 1 |
| `partial` | a keyword stands in the CV only in another form, "evals" for "evaluations" (GEN-09, #96) | 0.5 |
| `fail` | the Check does not hold, and the profile has what is needed to fix it | 0 |
| `missing_fact` | the Check does not hold because the profile lacks the fact, and the candidate was asked and did not give it | 0 |
| `not_asked` | the Check does not hold because the profile lacks the fact, and there is no record that the candidate was asked | 0 |
| `not_applicable` | the vacancies and the profile give the rule nothing to work on, for example SKILL-03 when no vacancy names a language | left out |
| `overridden` | the candidate overrode the rule here after a warning (GEN-10) | left out, listed in the report |
| `pending` | needs the rendered file, which does not exist yet | left out until then |

- `not_applicable` is decided from the vacancies and the profile, never from what is absent in the CV. A CV gains nothing by leaving a section out.
- A rule with places has the share of its counted places that pass, a `partial` place counts 0.5. It is shown as `partial` when some pass and some do not. Only rules with a place can be `partial`; GEN-05 is the one exception, and its `partial` counts 0.5.
- A test of the whole CV or of a whole section inside a rule with places makes the whole rule `fail`: the order of the skills in GEN-12, the total of STYLE-01, the position of the section in SKILL-01.
- Where asking the candidate satisfies the Check of a card (EXP-04, GAP-01, GEN-13), a recorded question is a `pass`, whatever the answer.
- Only places with `fail` and keywords with `partial` go back to the writer; a `partial` the writer answers with "does not read naturally" stays and is not sent again. `not_asked` is shown to the candidate as a question with the report and does not stop the run. `missing_fact` goes nowhere: rewriting cannot fix it.
- An override covers the places that cite its `refs` or, without refs, the places the agent matches to its `subject`. The rest of the rule is judged as usual.
- The candidate's skipped questions are recorded, also those about the profile, each with its date and the unit or field it asked for. `confirmation.json` gets these items in #58.

### Score

- Score = 100 × sum of (weight × result) / sum of weights, over the rules that count, rounded to a whole number. It is `null` when no rule counts.
- There are two scores: **CV rules** (`rules/`) and **style** (`style/`). They are not added up: the style folder is reused in other projects.
- The verdict is separate from the scores:
  - `blocked`: a text of the CV is not backed by the profile (see "Every fact is backed"); no PDF is made;
  - `failed`: a rule of weight 1.0, or LAYOUT-03, has the result `fail`; the PDF is made and marked as failed;
  - `passed`: everything else. `partial`, `missing_fact` and `not_asked` in a rule of weight 1.0 do not fail the CV and are shown first.
- While anything is `pending`, the scores and a `passed` verdict are preliminary. A failure is final at once.
- A score compares versions of one CV. It is not a chance of an interview, and the page and the report do not present it as one.
- Rules with weight "none" (GEN-03, GEN-10), the rule for the cover letter (GEN-14), the LAYOUT rules and the rule about printed addresses (GEN-15, which the PDF creator always keeps) are not in the score.
- GEN-05 is an umbrella with weight 1.0. It has the result `fail` when HEADER-01, HEADER-02, HEADER-03, SUM-01 or EXP-01 has a `fail`, or when the header or the summary is not in the rendered top third. The start of the most recent job belongs there too, but GEN-06 puts the competencies and the skills before it: when it starts lower on the first page, GEN-05 is `partial`; when it is not on the first page, `fail`. The rendered check looks only for what `cv.json` has, so a missing fact does not fail it twice.

### Who runs a check

- **Code** runs everything that can be decided without reading for meaning: order, presence, counts, lists of phrases, ids, dates, numbers against the profile, copied words.
- **The connected agent** judges the rest, in a separate context that has not written the CV. It gets the CV, `requirements.json`, `match.json`, `confirmation.json`, the whole profile and the cards to judge, so that it also sees what the writer left out. Each verdict carries a verbatim quote from the CV, or names what is absent. Code rejects a verdict whose quote is not in the CV and a missing verdict.
- When one card has both kinds of checks, a place passes only if both pass; a `fail` beats every other result.
- After an edit only the rules whose text or inputs changed are judged again. The other verdicts are kept, so a score does not move without a reason.

| Run by | Rules, with the place in brackets when the rule is checked place by place |
|---|---|
| Code | EDU-02 (entry), HEADER-01, HEADER-02, GAP-01 (gap), SKILL-03 (language), GEN-01 (text), GEN-06, STYLE-01 (text), STYLE-02 (text) |
| Code and agent | EDU-01, EXP-01 (job), EXP-02 (bullet), EXP-03 (job), EXP-04 (number), EXP-05 (job), HEADER-03, SKILL-01 (skill), SUM-01, SUM-02 (industry or market), GEN-02, GEN-04 (text), GEN-07, GEN-09 (keyword), GEN-11, GEN-12 (term or text), STYLE-03 (list) |
| Agent | EXP-06 (bullet), PROJ-01 (project), SKILL-02 (competency), GEN-08 (section), GEN-13 (problem), STYLE-04 (term) |
| Also with `pdf-report.json` | GEN-05, GEN-11 (hidden or tiny text), LAYOUT-03, the line counts of EXP-03, SUM-01, GEN-04 and EDU-02 |

Line counts depend on the layout. Before the PDF exists they are estimated from the number of characters and only warn; the result comes from the rendered file.

Clarifications of single cards:

- **EXP-01, EXP-03** apply to entries of type `job`. An entry of type `line` (older jobs in short, a note about a gap) is checked only for its order, when it has a period. Bullets are required only when the profile has achievements for the job. Jobs are ordered by end date, then by start date. The most recent job of the profile must be in the CV.
- **GEN-02, SUM-01**, no company name: code finds the names of the hiring companies, the agent decides whether the text means the employer. The candidate's own employers in the experience and technologies of the same name do not count.
- **GAP-01:** with dates given only as years, a gap counts when its shortest possible length is over the threshold.
- **Style rules** are checked on the summary, the role paragraphs, bullets and lines, not on facts copied from the profile. STYLE-03 skips skills, competencies and education.

LAYOUT-01 to LAYOUT-03 (comments in the epic "PDF creator" (#5)) are properties of the template and the file. LAYOUT-03 (weight 1.0) is checked from `pdf-report.json`, counts in the verdict only and can fail the CV. LAYOUT-01 and LAYOUT-02 are checked once by the tests of the PDF creator and are not scored for each CV.

### Every fact is backed

That the CV says nothing the profile does not hold is checked before any rule. Code checks copied facts and numbers against the cited units; the agent checks that each text says no more than its units do. A text that fails is an error, not a lower score. It goes back to the writer within the same two retries; after them the verdict is `blocked`, the report lists the texts and no PDF is made. The check runs again after the humanizer, and an edit that says more than its units is reverted. A record under GEN-10 can cover a claim the candidate gave, never one the agent made up.

### Order of the repairs

1. First validator run: places with `fail` in the CV rules and unbacked texts go to the writer, at most two times (ADR 34).
2. The humanizer gets the style findings, and only it. The validator runs again; at most two rounds (ADR 34).
3. The PDF is made and the `pending` checks get their results. When a line count or the first page fails, the writer gets the measured excess once, and steps 1 to 3 run for the changed texts without a further return from step 3.
4. What still fails is in the report.

This changes ADR 34 in three points: a `blocked` CV gets no PDF, there is one return after the PDF, and `confirmation.json` also records the questions about the profile that the candidate skipped.

### Over-optimization (GEN-12)

- **Backing:** each term of the vacancy in the CV cites a profile unit or a recorded confirmation. Code.
- **Context:** each term in the CV that comes from a must-have requirement (`priority` in `requirements.json`) of the kind `skill` or `competency` is used in an experience bullet or a project. Code finds the term and its known variants; the agent decides when only the meaning matches.
- **Own words:** a run of 8 or more words in a row inside one text, that is also in a vacancy of the group, fails. Skills and competencies are not checked for this. Case and punctuation are ignored. Names of technologies, job titles and the vacancy's keywords count as one word each. Code.
- **Order:** the skills fail when five or more stand next to each other in the CV and also next to each other, in the same order, among the skills of one vacancy. An order that follows from how many vacancies ask for each skill is not a failure. Code.

### Region (GEN-09)

When the region in the candidate profile is in the EU, the human reader comes first: the weights of GEN-04 and GEN-12 are multiplied by 1.2, up to 0.95, so that no rule becomes a reason to fail the CV by region. GEN-05 already has weight 1.0. The style score itself does not change, but signs of AI writing cost more there (GEN-09): the style findings are shown first, and a style score under 80 is a warning beside the verdict. The region comes from the profile, not from the vacancy (ADR 42). The region is free text: code maps it to the EU when every place in it is a member state or the EU itself. Any other, mixed or missing region uses the weights of the cards.

### Thresholds

First values, kept in one data file that both the validator and the prompts read:

| Threshold | Value |
|---|---|
| Copied words in a row (GEN-12) | 8 |
| Skills in the order of a vacancy (GEN-12) | 5 |
| Number of skills (SKILL-01), warning only | more than 20 |
| Style score that gives a warning in the EU | under 80 |
| Career gap (GAP-01) | 6 months |
| List items with one opening (STYLE-03) | 3 |

They are first guesses. #59 tries them on real CVs, locally, and changes the file when a good CV fails or a bad one passes.

## Consequences

- `report.json` holds the result of each rule with its evidence, both scores, the verdict and the hash of the `cv.json` it judged.
- The humanizer gets the texts, the style rules and the style findings only. It does not see the CV rules or the score, so `style/` stays reusable.
- A new card needs an entry in the table above in code. A test fails when a card has no check.
- The open questions "Mirroring the vacancy" and "Region and the balance of the readers" of `tailor-cv/rules/general.md` are answered here with first values.
