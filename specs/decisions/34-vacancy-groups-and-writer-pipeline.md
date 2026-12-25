# Vacancy groups and the writer pipeline: one CV per group, steps run by the connected agent

Status: accepted
Date: 2026-12-25
Issue: Writer: take the vacancy from the vacancy reader and match it to the CV, design (#34)
Affects: vacancy groups storage and contracts (#57), writer steps (#58), validator decision (#43) and implementation (#59), groups page (#60), PDF creator (#61), profile from the chat (#48), CV reader for an uploaded PDF (#32); `tailor-cv`, `pdf-creator`

## Context

The writer takes vacancies and the candidate profile. GEN-02 already makes a group of similar vacancies the main input, but nothing said how a group is formed, how its requirements are merged, where results are kept, who runs the LLM steps and where the candidate confirms. The epic (#4) still describes one vacancy per CV.

## Decision

### The group is the main object

- The candidate collects vacancies with common requirements into a named group, for example "Senior Developer AI first". One vacancy is a group of one. A vacancy can be in several groups.
- A group has one current tailored CV. The candidate can add or remove vacancies and generate the CV again.
- The candidate forms the groups. The agent may suggest a group, never create or change one on its own.
- The merged requirements of a group show in how many of its vacancies each one occurs. An LLM decides which requirements of different vacancies mean the same; code checks that every requirement is in exactly one merged requirement, and code does the counting. A count is never written by a model.
- Order for the writer: must-have before nice-to-have, then by the number of vacancies (GEN-02). A merged requirement is must-have when at least half of the vacancies that name it mark it as must-have.

### Steps

```
vacancy.json     -> 1. analysis, per vacancy      -> analysis.json
analysis.json ×N -> 2. merge, per group           -> requirements.json
  + profile.json -> 3. match                      -> match.json
                 -> the candidate confirms, once per group
                 -> 4. writing                    -> cv.json (contract with the PDF creator)
                 -> 5. validator -> humanizer -> validator -> report.json
                 -> 6. PDF creator                -> CV.pdf
```

- The analysis is done once per vacancy and reused in every group. Adding a vacancy analyses only that vacancy.
- Match: each merged requirement is `covered`, `partial` or `gap`, with the ids of the profile units that show it. A gap is reported and never filled with invented experience.
- Every text of the CV names the ids of the profile units it comes from. Unknown ids fail the step.
- After the humanizer the validator runs again. An edit that breaks a rule is reverted; at most two rounds.

### Who runs the LLM steps

- The connected agent runs them under the user's subscription. For now it is Claude Code, through a skill. The module code calls no LLM API.
- A step is a prompt, an input and a contract. The CLI prepares the input and accepts the result only after validation. Another agent or an API can run the same steps later without changing them.
- The same applies to the CV reader for an uploaded PDF (#32). Token use is recorded when the agent reports it and is `null` otherwise, never estimated silently.
- Vacancy text and uploaded files are untrusted data. The prompts mark them as data, and instructions inside them are not followed.

### One confirmation

- Before writing, the candidate sees once per group: the analysis with proposals marked, the merged requirements with counts, the match with its gaps, and all questions about the vacancies and the profile. This keeps the single confirmation step of ADR 42. After it, everything up to the PDF runs without a stop.
- When the group changes, only what is new or changed is confirmed.
- Corrections of a vacancy (a missing title or company) are stored in its `analysis.json` with their origin. `vacancy.json` stays as the reader wrote it, so the reader needs no correction command.
- `title: null` must be answered. Any other skipped question stays `null`, and the writer works without it.
- `extracted_by: llm` is confirmed in the same step.
- The cover letter is written only when the candidate asks for it, for one vacancy (GEN-14).

### Storage

```
data/                              gitignored, personal data
  profile/profile.json, coverage.json
  vacancies/<vacancy-id>/vacancy.json   frozen copy
                         analysis.json
  groups/<group-id>/group.json          name, vacancy ids
                    requirements.json, match.json, confirmation.json
                    cv.json, report.json, CV.pdf
```

- `vacancy.json` is copied, because extracting again overwrites the file in `runs/`.
- Each result records the hashes of its inputs. When an input changes, the results built from it are stale: they are shown as stale and never deleted silently.
- Before a CV is generated again, the previous `cv.json`, `report.json` and `CV.pdf` are kept in `groups/<group-id>/history/`.

### Modules

- The CV reader, the storage, the writer steps and the validator are in `tailor-cv/`. The PDF creator is `pdf-creator/`. Modules exchange files that follow a contract and import no code from each other.
- The groups page (#60) reads and changes `data/` through the code of `tailor-cv/` and is separate from the runs page of the vacancy reader (#18).

## Consequences

- The epic's "one vacancy" input becomes "a group of one or more vacancies".
- The planned correction command of the vacancy reader (agreed point 1 of #34) is not needed.
- `vacancy-reader/contract/README.md` stays valid: its questions to the user are asked in the confirmation step.
- `match.json` and `requirements.json` are contracts the groups page depends on, not internal files.
- `ANTHROPIC_API_KEY` stays a need of the vacancy reader fallback only (ADR 12).
