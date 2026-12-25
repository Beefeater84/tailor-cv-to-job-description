# Validator: how the rules are checked and the CV is scored

Status: accepted
Date: 2026-12-25
Issue: Validator: check a tailored CV against the writing rules and score it (#43)
Affects: validator and humanizer implementation (#59), writer steps (#58), groups page (#60), PDF creator (#61); `tailor-cv`

## Context

Every rule card in `tailor-cv/rules/` and `tailor-cv/style/` has a Check and a Weight. Nothing said how a check is run, how the weights make one score, or what happens to a rule that cannot be checked or that the candidate overrode. The order of the steps and the retries are decided in ADR 34.

## Decision

### Result of a rule

Each rule gets one result, with evidence: the place in the CV, the quoted text and a short reason.

| Result | Meaning | In the score |
|---|---|---|
| `pass` | the Check holds | 1 |
| `partial` | most places pass, some do not; only for rules checked place by place | the share of places that pass |
| `fail` | the Check does not hold | 0 |
| `missing_fact` | the Check does not hold because the profile lacks the fact, and the candidate was asked | 0 |
| `not_applicable` | the rule has nothing to work on, for example SKILL-03 when no vacancy names a language | left out |
| `overridden` | the candidate overrode the rule after a warning (GEN-10, recorded in the profile's `decisions`) | left out, listed in the report |
| `pending` | the rule needs the rendered file, which does not exist yet | left out until then |

`missing_fact` is not sent back to the writer, because rewriting cannot fix it.

### Score

- Score = 100 × sum of (weight × result) / sum of weights, over the rules that count, rounded to a whole number.
- There are two scores: **CV rules** (`rules/`) and **style** (`style/`). They are not added up: the style folder is reused in other projects.
- The report gives the verdict separately from the scores: `failed` when a rule of weight 1.0 has the result `fail` or `partial`, else `passed`. `missing_fact` does not fail the CV, but is shown first among the things to do.
- While any rule is `pending`, the scores and a `passed` verdict are marked as preliminary. A failure is final at once.
- A score compares versions of one CV. It is not a chance of an interview, and the page and the report do not present it as one.
- Rules with weight "none" (GEN-03, GEN-10) and rules for the cover letter (GEN-14) are not scored.
- GEN-05 is an umbrella with weight 1.0. It fails when HEADER-01, HEADER-02, HEADER-03, SUM-01 or EXP-01 has the result `fail`, or when the rendered top third does not hold them. A `partial` or `missing_fact` in one of them does not fail it.

### Who runs a check

- **Code** runs everything that can be decided without reading for meaning: order, presence, counts, lists of phrases, ids, dates, numbers against the profile, copied words.
- **The connected agent** judges the rest, in a separate context that has not written the CV. It gets the CV, the analysis, the profile units the CV cites and the cards to judge. Each verdict carries a verbatim quote from the CV, or names what is absent. Code rejects a verdict whose quote is not in the CV and a missing verdict.
- When one card has both kinds of checks, the worse result counts.
- After an edit only the rules whose text or inputs changed are judged again. The other verdicts are kept, so a score does not move without a reason.

| Run by | Rules |
|---|---|
| Code | EDU-02, EXP-01, HEADER-01, HEADER-02, GAP-01, SKILL-03, GEN-01, GEN-06, STYLE-01, STYLE-02 |
| Code and agent | EDU-01, EXP-02, EXP-03, EXP-04, EXP-05, HEADER-03, SKILL-01, SUM-01, SUM-02, GEN-02, GEN-04, GEN-07, GEN-09, GEN-12, STYLE-03 |
| Agent | EXP-06, PROJ-01, SKILL-02, GEN-08, GEN-13, STYLE-04 |
| Code, with `pdf-report.json` | GEN-05, GEN-11, the line counts of EXP-03, SUM-01, GEN-04 and EDU-02 |

Line counts depend on the layout. Before the PDF exists they are estimated from the number of characters and only warn; the result comes from the rendered file.

LAYOUT-01 to LAYOUT-03 (comments in the epic "PDF creator" (#5)) are properties of the template and the file. LAYOUT-03 (weight 1.0) is checked from `pdf-report.json` and can fail the CV. LAYOUT-01 and LAYOUT-02 are checked once by the tests of the PDF creator and are not scored for each CV.

### Every fact is backed

That the CV says nothing the profile does not hold is checked before any rule. Code checks copied facts and numbers against the cited units; the agent checks that each text says no more than its units do. A text that fails is an error, not a lower score: it goes back to the writer, and no CV with such a text gets a PDF. A record under GEN-10 can cover a claim the candidate gave, never one the agent made up.

### Over-optimization (GEN-12)

- **Backing:** each term of the vacancy in the CV cites a profile unit or a recorded confirmation. Code.
- **Context:** each must-have term in the skills is also used in an experience bullet or a project. Code finds the term and its known variants; the agent decides when only the meaning matches.
- **Own words:** a run of 8 or more words in a row that is also in a vacancy of the group fails. Case and punctuation are ignored. Names of technologies, job titles and the vacancy's keywords count as one word each. Code.
- **Order:** the skills fail when five or more follow each other in the order of one vacancy. Code.

### Region (GEN-09)

When the region in the candidate profile is in the EU, the human reader comes first: the weights of GEN-04 and GEN-12 are multiplied by 1.2, up to 0.95, so that no rule becomes a reason to fail the CV by region. GEN-05 already has weight 1.0. The style score is separate and does not change. The region comes from the profile, not from the vacancy (ADR 42). Other regions use the weights of the cards.

### Thresholds

First values, kept in one data file that both the validator and the prompts read:

| Threshold | Value |
|---|---|
| Copied words in a row (GEN-12) | 8 |
| Skills in the order of a vacancy (GEN-12) | 5 |
| Number of skills (SKILL-01), warning only | more than 20 |
| Career gap (GAP-01) | 6 months |
| List items with one opening (STYLE-03) | 3 |

They are first guesses. #59 tries them on real CVs, locally, and changes the file when a good CV fails or a bad one passes.

## Consequences

- `report.json` holds the result of each rule with its evidence, both scores, the verdict and the hash of the `cv.json` it judged.
- The humanizer gets texts and the style rules only. It does not see the CV rules or the score, so `style/` stays reusable.
- A new card needs an entry in the table above in code. A test fails when a card has no check.
- The open questions "Mirroring the vacancy" and "Region and the balance of the readers" of `tailor-cv/rules/general.md` are answered here with first values.
