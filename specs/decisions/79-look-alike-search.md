# Look-alike search: filters proposed from the vacancies of a group, and similarity counted by code

Status: accepted
Date: 2026-12-27
Issue: Look-alike search from example vacancies (#79)
Affects: `vacancy-search`, `tailor-cv`, `app`; extends the ADRs `60-groups-page-and-start-of-the-agent.md`, `75-vacancy-search-storage-and-contracts.md` and `78-ranking-and-market-map.md`

## Context

A candidate often has two or three vacancies that are just right, and wants more like them. To turn them into filters by hand is guesswork: the same work has several titles. The job sources have no search by example. They take filters only. After a search, the candidate wants to see first what is close to the examples.

The approach is in [a comment on the look-alike search (#79)](https://github.com/Beefeater84/tailor-cv-to-job-description/issues/79#issuecomment-8123934657). The owner left the decisions of this epic to the agent and has not reviewed them yet.

## Decision

### The examples are the vacancies of the group

- There is no second list of examples. To add one is to add a vacancy to the group: by its address, from the saved ones, or from the found list.
- One vacancy is enough. 3 to 5 similar ones work best, as for the CV. Filters are proposed from the newest 5 at most. Similarity looks at all of them.

### A model proposes, code checks, a person saves

- The connected agent reads the examples and proposes filters, with a short reason for each. This is a step as in ADR `34-vacancy-groups-and-writer-pipeline.md`: the code calls no model. The user starts it with a button or in the chat, because it uses the subscription.
- Code checks the answer. Each value comes from the data of a source or from a quote in an example. The titles find the examples, or the proposal says which one they miss and why. No other filter would drop an example.
- A filter stays open when the examples do not say enough. Its reason then says what was seen.
- The number of results, the age of the postings, companies to leave out and agencies are not proposed: no example says them. Saved values stay.
- A saved filter also stays where the proposal leaves that filter open. To clear it would make the next search wider without a word. The field says that the filter was kept, and where the proposal replaces a saved filter, what it was.
- A proposal changes no filters and starts no search. The person sees it in the filter form, changes it, and saves or discards it. A paid search still needs the shown price (ADR `76-collection-sources-cost-and-duplicates.md`).
- A proposal is outdated when the examples are other ones now, or have changed. The page says so. It can still be used.
- Filters saved from a proposal, also edited ones, are a group source of kind `examples` with the ids of the examples. Filters set in any other way are of kind `filters`.

### Similarity, by code

- Every found vacancy is compared with each example, and the closest one counts. A group can hold two kinds of examples, and an average would be like neither.
- The result is a band (very similar, similar, little in common), the closest example and what the two share. The rules and their numbers are in `vacancy-search/src/rank/similar.ts`, not here.
- It rests mostly on the skills that the ranking recognises. A skill that few found vacancies name counts more, a general one little. Title, level and work format change the result a little. Another profession in the title means little in common.
- Too little text to compare is "unknown", not "little in common".
- A found vacancy that is an example itself, also under another address, is not similar to itself. The page says that it is in the group.
- It counts as the example only when the title is the same and the texts leave no doubt. Another team or place in the title is another opening. In doubt there are two: a wrong "the same" would hide one of the best matches.

### The order "Most similar first"

1. The band of similarity. What cannot be compared stands before what has little in common.
2. In one band, the final order of ADR `78-ranking-and-market-map.md`. What clearly does not suit the candidate stands at the end of its band: read as poor, or, when it is not read, with a country, a language or a work format that does not suit.
3. Without a profile, the score of the similarity decides inside a band.

The page offers this order when the group has a vacancy that can be compared. It chooses it by itself when the filters came from examples.

### Similarity and fit are never one number

They answer two questions: "is it like the ones I chose?" and "does it suit me?". A similar vacancy can be a poor fit. The page shows them in two lines that look different, and neither changes the other. The score of the similarity is not shown.

### The page

- The proposal opens in the filter form, with each reason at its field. When somebody types in the form, or is about to start a search, it waits behind a button.
- The window of Claude Code is followed apart from the reading of found vacancies, by the same rules. Every tab sees it. It ends with a proposal, after 10 minutes without a sign of work, or when the user says that the window is closed.
- **The window is closed** also gives back what that window still holds, at once and for every tab. The same is now true for the reading of found vacancies. Before, only the command `rank:drop` did it.
- Taking a vacancy changes what the others are compared with. The rows do not move under the hand: a new order waits behind the button above the list. In the other orders nothing waits, because the order does not change.

### Storage

- The proposal is in the new table `filter_proposal` of `data/search.sqlite`, one for each group, until it is saved or discarded. The database has version 7 now.
- Similarity is not stored. The server makes it together with the ranking.

## Consequences

- With one example the filters follow that one text closely. With unlike examples they are broad. The page names the unlike ones.
- Code cannot tell whether a title is a good one. That is why a person saves the filters.
- A skill that the vocabulary does not know is not seen, so texts of professions outside it are often "too little text to compare".
- Each taken vacancy makes the server compare the found ones again. That takes one to two seconds for 1000 found vacancies and 5 examples, in a thread of its own, and the list stays usable meanwhile.
- The page starts a third fixed task in Claude Code, with the safety rules of ADR `60-groups-page-and-start-of-the-agent.md`.
- Title filters now treat "Full Stack", "Full-Stack" and "Fullstack" as one, and front end, back end and dev ops in the same way. This holds for every search, also for filters saved before, and the paid source is sent all spellings. A repeated search asks only for newer postings, so older ones in another spelling come only with `--full`.
