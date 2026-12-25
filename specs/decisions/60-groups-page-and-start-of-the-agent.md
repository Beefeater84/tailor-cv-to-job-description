# Groups page: a local server in `tailor-cv` that opens Claude Code in a terminal window

Status: accepted
Date: 2026-12-25
Issue: Groups page: vacancies, merged requirements and the CV of a group (#60)
Affects: ADR `34-vacancy-groups-and-writer-pipeline.md` (answers its open question); `tailor-cv`, the skill `tailor-cv`

## Context

ADR 34 left open how the groups page starts the connected agent and shows the confirmation. The steps need a model under the user's subscription, questions to the candidate and permissions for commands. The texts of the vacancies are untrusted.

## Decision

- The page opens Claude Code in a **visible terminal window** with the skill `tailor-cv` and the group. The confirmation and every question are in that conversation. The page shows the state of `data/` and follows it every two seconds.
- Not chosen: running `claude -p` hidden behind the page. It would need permissions given in advance to an agent that reads untrusted pages, and the one confirmation would need a second interface.
- The command line holds fixed words, the group id and the name of a file, all of safe characters. Addresses of new vacancies go into `data/work/page-<time>.json`, which the skill reads.
- `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are taken out of the environment of that window, so the steps run under the subscription.
- Only Windows opens a window for now. Elsewhere the page shows the command to run, with the data folder of the page and without the keys.
- The page changes groups through the storage functions. It has no order of steps and no counting of its own.
- The server listens on 127.0.0.1. It checks `Host` on every request, and `Origin` and the content type on every change, because a change can open a terminal.

## Consequences

- After a new vacancy the old counts and the old CV stay visible, marked as stale, until Claude Code has run.
- The page does not know whether a window is still open. Two windows for one group can work side by side; the storage refuses a result whose inputs have changed.
- Deleting a group stays a command (`group:delete`).
- The server repeats a few lines of the runs page of the vacancy reader: modules import no code from each other (ADR 34).
