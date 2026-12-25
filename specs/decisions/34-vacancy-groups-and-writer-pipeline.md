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
- Order for the writer (GEN-02): by the number of vacancies that ask for a requirement; with equal numbers, must-have before nice-to-have. A vacancy counts once per merged requirement, as must-have if any of its requirements there is must-have. A merged requirement is must-have when at least half of the vacancies that name it mark it as must-have.
- `requirements.json` holds the whole merged analysis (V-01, V-02, V-05 to V-13 of `tailor-cv/vacancy-data.md`). Keywords, areas of work, industries and market types are unions. A flag is true when it is true in at least half of the vacancies. The highest required level of a language wins. The target title and seniority are proposed and confirmed. One to three problems are kept for the group.
- 3 to 5 vacancies is the recommended size (GEN-02), not a limit.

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
- Every text of the CV names the profile units it comes from. A reference is a unit id or, for blocks without ids (ADR 30), a path: `person`, `search`, `contacts`, `languages/<n>`, `education/qualifications/<n>`, `education/certifications/<n>`, `hobbies/<n>`. Paths are valid for the profile hash recorded in the file. A computed value names the units it is computed from. Section headings need no reference. An unknown reference fails the step.
- `cv.json` records the vacancy ids and the `source_url`s it was built from.
- Failures of the first validator run go back to the writing step, at most two times. Then the humanizer edits the text and keeps its references, and the validator runs again. An edit that breaks a rule is reverted; at most two rounds.
- What still fails is listed in `report.json`. The PDF is still made, and the CV is marked as failed when a rule of weight 1.0 fails.
- Some rules check the rendered file (GEN-05, GEN-11, LAYOUT-03). The PDF creator writes `pdf-report.json`, and the validator adds its results to `report.json`. Until then those rules are `pending`.

### Who runs the LLM steps

- The connected agent runs them under the user's subscription. For now it is Claude Code, through a skill. The module code calls no LLM API.
- A step is a prompt, an input and a contract. The CLI prepares the input and accepts the result only after validation. Another agent or an API can run the same steps later without changing them.
- The same applies to the CV reader for an uploaded PDF (#32). Token use is recorded when the agent reports it and is `null` otherwise, never estimated silently.
- Vacancy text and uploaded files are untrusted data. The prompts mark them as data, and instructions inside them are not followed.

### One confirmation

- Before writing, the candidate sees once per group: the analysis with proposals marked, the merged requirements with counts, the match with its gaps, and all questions about the vacancies and the profile. This keeps the single confirmation step of ADR 42. After it, everything up to the PDF runs without a stop.
- Answers are saved first: facts about a vacancy in its `analysis.json`, facts about the candidate in `profile.json`. Merge and match then run again without a second confirmation. Gaps that remain are reported.
- Confirmations and corrections about one vacancy (a missing title or company, a proposal, the split into must-have and nice-to-have) are stored in its `analysis.json` with their origin and apply in every group. Analysing the vacancy again keeps them. `vacancy.json` stays as the reader wrote it, so the reader needs no correction command.
- `confirmation.json` holds only the answers about the group (merge, match, gaps), each with the hash of what was confirmed, so only new or changed items are asked again.
- `title: null` must be answered. Any other skipped question stays `null`, and the writer works without it.
- `extracted_by: llm` is confirmed in the same step.
- The cover letter is written only when the candidate asks for it, for one vacancy (GEN-14).

### Storage

```
data/                              at the repository root, gitignored, personal data
  profile/profile.json, coverage.json
  vacancies/<vacancy-id>/vacancy.json   frozen copy
                         analysis.json
  groups/<group-id>/group.json          name, vacancy ids
                    requirements.json, match.json, confirmation.json
                    cv.json, report.json, pdf-report.json, CV.pdf
                    history/<timestamp>/
```

- `vacancy.json` is copied, because extracting again overwrites the file in `runs/`.
- Ids are generated once and do not change on rename. A vacancy is identified by its `source_url`: adding it again with other content replaces the copy.
- Each result records the hashes of its inputs. The hash of a group covers its vacancy ids, not its name. When an input changes, the results built from it are stale: they are shown as stale and never deleted silently.
- Before a CV is generated again, the previous `cv.json`, `report.json`, `pdf-report.json` and `CV.pdf` are moved to `groups/<group-id>/history/<timestamp>/`.
- All new contracts follow the common rules of ADR 8: `schema_version`, every key present, a strict producer, a consumer that checks the major version.

### Modules

- The CV reader, the storage, the writer steps and the validator are in `tailor-cv/`. The PDF creator is `pdf-creator/`. Modules exchange files that follow a contract and import no code from each other.
- The PDF creator prints an HTML and CSS template with headless Chromium through Playwright.
- The groups page (#60) is part of `tailor-cv/`, reads and changes `data/` through its code, and is separate from the runs page of the vacancy reader (#18). It runs no LLM step itself: it starts the connected agent. How it does that and shows the confirmation is decided in #60.

## Consequences

- The epic's "one vacancy" input becomes "a group of one or more vacancies".
- The storage of the profile, which ADR 30 left to "Profile from the chat" (#48), is `data/profile/profile.json`.
- The contract, storage and steps of the cover letter are decided together with its rules. The tasks #57 to #61 cover the CV only.
- The planned correction command of the vacancy reader (agreed point 1 of #34) is not needed.
- `vacancy-reader/contract/README.md` stays valid: its questions to the user are asked in the confirmation step.
- `match.json` and `requirements.json` are contracts the groups page depends on, not internal files.
- `ANTHROPIC_API_KEY` stays a need of the vacancy reader fallback only (ADR 12).
