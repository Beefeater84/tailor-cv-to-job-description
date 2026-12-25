# Profile from the chat: changes, a log and a history

Status: accepted
Date: 2026-12-25
Issue: Profile from the chat: ask for missing facts and update the profile (#48)
Affects: ADR `30-candidate-profile-contract.md` (extended); validator and humanizer implementation (#59), groups page (#60); `tailor-cv`

## Context

The profile holds facts read from a source CV and facts the candidate gives in the chat. A correction must win over the source, the source is read again when it changes, and `cv:read --force` used to replace the file with everything the candidate had answered. The origin of a unit (ADR 30) has a place for one kind only, so an edit of a unit from the CV would lose where it came from.

## Decision

- The profile is changed only by a list of changes: `set`, `add`, `remove`, `decide`. The agent never writes the file. All changes are applied and validated together, or none.
- A changed unit gets the origin of the answer (`candidate` or `agent_confirmed`) with the day. The values and the origin before go to the log.
- The log `data/profile/profile-changes.json` and the versions in `data/profile/history/<time>/` are beside the profile, not in it: the contract of ADR 30 stays as it is. Each change, new reading and restore first keeps the version before. Nothing is deleted from the history.
- Reading a source CV over a profile with answers is refused with the list of them. `--keep-answers` makes the logged changes again on the new profile and names those that no longer fit. `--force` replaces the profile, names what was lost and keeps the old version.
- When a correction replaces a number that another unit still has, the command names that unit. Code does not change it: only the agent and the candidate know whether it is the same fact.

## Consequences

- A page or another agent that lets the candidate edit the profile sends changes, not a file.
- A profile written over by hand has no log for the edit, so `--keep-answers` cannot make it again.
- Units without an id (languages, education, hobbies) are found again by their name. A renamed one is reported as no longer fitting.
- The history grows with every change and is not cleaned. It holds personal data, in `data/`.
