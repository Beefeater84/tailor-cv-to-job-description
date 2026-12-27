# Vacancy search contracts

The data formats of the search. The JSON Schema of each one describes every field.

| Contract | What it holds | Schema | Example |
| --- | --- | --- | --- |
| Filters | What to search for | [`filters.schema.json`](filters.schema.json) | [`examples/filters.example.json`](examples/filters.example.json) |
| Found vacancy | A vacancy a job source returned, with its postings | [`found-vacancy.schema.json`](found-vacancy.schema.json) | [`examples/found-vacancy.example.json`](examples/found-vacancy.example.json) |
| Run | One request to one source: filters, state, counts, cost | [`run.schema.json`](run.schema.json) | [`examples/run.example.json`](examples/run.example.json) |
| Group search | The sources of a group and the marks of its found vacancies | [`group-search.schema.json`](group-search.schema.json) | [`examples/group-search.example.json`](examples/group-search.example.json) |
| Candidate summary | What the ranking knows about the candidate | [`candidate.schema.json`](candidate.schema.json) | [`examples/candidate.example.json`](examples/candidate.example.json) |
| Filter proposal | Filters that a model has read out of the vacancies of a group | [`proposal.schema.json`](proposal.schema.json) | [`examples/proposal.example.json`](examples/proposal.example.json) |
| Assessment | What a model said about a found vacancy of a group | [`assessment.schema.json`](assessment.schema.json) | [`examples/assessment.example.json`](examples/assessment.example.json) |

## Common rules

- Every key is present. `null` means "no value"; in filters it means "this filter is not set".
- A string or a list is never empty: use `null`.
- `schema_version` is `MAJOR.MINOR`, now `1.0`. A breaking change is a new major version.
- An id is safe as a folder name, also on Windows. A time has a full offset, such as `Z` or `+02:00`.
- A record is checked before it is written to the database and after it is read. The error lists what is wrong.

The validators are in `../src/contract/`. They check the schema first, then what a schema cannot say.

## Rules to know

**Filters**

- At least one title and a limit are required.
- In a range, at least one end is set, and the minimum is not above the maximum.

**Found vacancy**

- The id is made from the company and the title, so one role in several cities has one id. Another opening with the same company and title needs an id of its own: `foundVacancyId` takes a third value for it.
- The title is the one of the posting that gave the text. Postings with other titles can belong to the vacancy, for example one for each country.
- `description` is the full text as Markdown. It comes from outside: treat it as untrusted data.
- `description_posting` names the posting that gave the description. Its URL is the URL of the vacancy.
- The URL of a posting must have a usable host.
- There are no fields for the names or e-mail addresses of recruiters.

**Run**

- Every filter that is set is in one list of `filter_use`: applied by the source, applied by code, or not applied.
- `source_run_id` is the id of the run at the source, stored before the results are waited for. With it an interrupted run can be continued. It is `null` for a source without runs of its own.
- In `counts`, `new` and `known` say whether a vacancy was stored before, for any group. `added` says how many of them the run added to its own group. Postings left out by the filters (`dropped`), by the limit (`over_limit`) and because they could not be read (`skipped`) are counted apart.
- `max_results` is what the source was asked for. It can differ from the limit of the filters.
- `max_cost_usd` is known before the start. It is `0` for a free source.
- The state (`queued`, `running`, `succeeded`, `failed`) decides which fields must have a value.
- The record does not say whether somebody still works on a run. The commands add a `status`: the state, or `interrupted` when the process that worked on an open run is gone. See ["For a program"](../README.md#for-a-program).

**Group search**

- A source of kind `examples` names its example vacancies; a source of kind `filters` does not.
- The marks are `new`, `hidden` and `taken`. Only `taken` has a `vacancy_id`, the id in `data/vacancies/`.
- A mark does not say what is in a group. Only `group.json` does. The commands and the page show a vacancy as `taken` also when the group has it by the address of one of its postings.

**Candidate summary**

- The CV writer makes it from the profile. It has no name and no contacts.
- `null` means that the profile does not say. The candidate may still have it.
- A skill is `backed` when a job, a project or a decision of the candidate stands behind it, and `named` when the profile only names it.
- `places` holds the words of the profile. The ranking finds the countries in them.

**Filter proposal**

- One per group, until the candidate saves the filters or discards it. It changes no filters and starts no search.
- It records the hash of each example it was made from. When the group has other examples now, or one has changed, the proposal is outdated; it is not deleted.
- The limit, the age of postings, excluded companies and agencies are not proposed: no example says them.
- A value comes from the data of the source or from a place in the text, which is in `read`. What no example says is `null`.
- A filter also stays `null` when it would be too narrow. Its entry in `reasons` then says what was seen.
- Filters saved from it, also edited, become a source of kind `examples`.

**Assessment**

- One per found vacancy and group. A new one replaces the old one.
- It records the hashes of the vacancy and of everything the model was given about the candidate, except the total years of work, which grow with time alone. That is more than the candidate summary. When one of them has changed, the assessment is outdated; it is not deleted.
- A restriction stops the candidate (`yes`) or not (`no`) only when `profile_refs` names what in the profile says so. Otherwise it is `unknown`. The profile does not say whether the candidate has the right to work in a country, so that is always `unknown`.
- It is removed together with the search data of the group.

## From a found vacancy to `vacancy.json`

The CV writer takes the [vacancy contract](../../vacancy-reader/contract/README.md), not a found vacancy. `toVacancyContract` in `../src/contract/vacancy.ts` converts one:

- the result has version `1.1` and `extracted_by: "api"`;
- the URL is the one of the posting that gave the description;
- `hiring_manager` and `company_description` are `null`;
- the skills of the source become `tags`;
- location, salary and the other search fields are not passed on.
