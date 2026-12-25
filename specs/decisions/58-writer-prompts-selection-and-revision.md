# Writer steps: prompts from the cards, the part of the profile, and rewriting by findings

Status: accepted
Date: 2026-12-25
Issue: Writer steps: analysis, merge, match and writing run by the connected agent (#58)
Affects: ADR `34-vacancy-groups-and-writer-pipeline.md` (filled in); validator and humanizer implementation (#59), groups page (#60); `tailor-cv`

## Context

ADR 34 decided the steps and who runs them. Open were: how the prompts follow the rules, how a profile of about 190 KB reaches the model, and how the validator gives work back to the writer.

## Decision

- **Prompts.** A prompt is a template with places for rule cards. The cards, the phrase lists and `tailor-cv/rules/thresholds.json` are read when the step is prepared. No rule is copied into a prompt. `thresholds.json` holds the first values of ADR 43 and the length of a printed line; the writer and the validator read the same file.
- **Selection.** The match gets the whole profile without the contacts. Only the writing gets a part: what the match names, and always the jobs with roles, duties and dates, the names of all projects, languages, education and decisions. What is left out is listed in the input, and the agent can ask for a unit with `--also`. A selection before the match is not allowed: code cannot know which experience fits.
- **Steps without a model.** Code merges a group of one vacancy, counts a merge again when every requirement has its place, and keeps a match whose inputs are the same.
- **Next step.** One function (`nextStep`) says what a group needs. The skill, the commands and later the page follow it and have no order of their own.
- **Answers.** All answers of one confirmation are one file, tried on a copy of the group first, then saved in the order of `tailor-cv/contract/writer.md`.
- **Rewriting.** A finding names a rule, a place in `cv.json` as a JSON pointer, a quote and a reason. The agent answers each with a new value for that place, or says which fact is missing. Code applies the changes and refuses any other.

## Consequences

- A card must keep the format of `tailor-cv/rules/README.md`: a card that cannot be read stops the writing step.
- The validator writes findings in this form and takes `unchanged` as questions for the candidate, not as passes.
- The match is the largest input: with a profile of 198 KB about 32,000 tokens (estimate). A much larger profile needs a new decision.
- A CV written again after a new vacancy is a new text: a line changed earlier by findings is not kept.
