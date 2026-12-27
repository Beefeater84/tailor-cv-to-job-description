# Mission

## Vision

An almost autonomous AI agent that tailors a CV to a group of similar job openings, or to a single one.
The user gives it links to job descriptions and collects similar vacancies into a group. The agent reads the vacancies, matches their merged requirements against the candidate's full experience, and produces a PDF CV for the group. A cover letter for one of the vacancies is written when the candidate asks for it.

The agent works on the candidate's side. It takes the candidate's real experience and shows it in the light the vacancies need. It never lies and never adds technologies, employers, dates or results the candidate does not have. Every decision in the project is judged from this side.

The problem it solves: a generic CV hides the experience that matters for a given role. Rewriting the CV and the cover letter by hand for every application is slow. The agent does this in one run: it brings the relevant experience and skills forward and leaves out what does not matter for the role.

## Target Audience

- Primary user: the candidate (the repository owner), applying for jobs.
- Interaction: the user passes vacancy URLs or collects vacancies by filters, groups them and receives a PDF CV per group. The interface is one local page in the browser (module `app/`, ADR `decisions/77-one-app-module.md`) and Claude Code, which the page starts for the steps of the writer (ADR `decisions/34-vacancy-groups-and-writer-pipeline.md`).
- Indirect readers of the output: recruiters, hiring managers and ATS systems that read the produced CV and cover letter.

## Terms

- **Source CV**: the CV the candidate gives: an index CV from `index-cv`, or an uploaded file such as a PDF. It is only input: the agent does not score or edit it.
- **Candidate profile**: all facts about the candidate in one format. It is built from the source CV and from the candidate's answers and corrections in the chat.
- **Tailored CV**: the CV the agent writes for one vacancy or for a group of vacancies of one role.
- **Vacancy group**: one or more vacancies with common requirements, collected by the candidate under a name. A group has one current tailored CV.
- **Vacancy reader**: the module `vacancy-reader/`, epic "Vacancy reader" (#3). It reads a vacancy from a URL.
- **Vacancy search**: the module `vacancy-search/`, epic of vacancy search (#74). It collects vacancies from job sources by the filters of a group. The filters are set by the candidate, or proposed from the vacancies of the group and saved by the candidate. It is used from the page or from the command line.
- **Found list**: the vacancies a search collected for a group, each marked `new`, `hidden` or `taken`. They are not in the group until the candidate takes them.
- **CV reader**: reads the source CV into the candidate profile.

## Core Business Rules

The pipeline has three stages. Each stage is an independent system with its own epic, and stages talk to each other only through defined contracts.

1. **Vacancy reader** (#3)
   - Input: a URL of a job description on the internet.
   - Reads the vacancy page and extracts its text with a parsing rule for the site. Rules are learned from examples (URL + expected text).
   - Output: the vacancy contract `vacancy.json`, with `source_url` (the original URL) — see `vacancy-reader/contract/README.md`.
2. **Writer** (#4)
   - Input: a group of one or more vacancies from the vacancy reader, plus:
     - **Candidate profile**: built by the CV reader from the source CV and the candidate's answers in the chat. The default source CV is `llms-full.txt` (~150 KB), the candidate's full CV for AI agents, published by the `index-cv` project at `https://cv.tony-m.dev/llms-full.txt`. It holds the summary, every project with role, period and results, and skills with evidence per project.
     - **Rules** for writing the CV and the cover letter.
     - **CV design sample**: the reference layout the PDF must follow.
   - Output: one tailored CV per group, and a cover letter for one vacancy on request. Relevant experience and the skills the vacancy asks for come first.
3. **PDF creator** (#5)
   - Input: the writer's output and the design sample.
   - Output: the CV as a PDF file, and the cover letter when there is one.

A vacancy search is a second way to get vacancies, next to their URLs. Its results go to the found list of a group; the candidate takes from it, and a taken vacancy reaches the writer as a vacancy contract.

Rules for the content:

- All output (CV, cover letter) and all project files are in English.
- The candidate profile is the only source of facts about the candidate. The agent selects, reorders and rephrases. It never invents experience, skills, employers, dates or results that are not in the candidate profile. When a fact the rules need is missing, the agent asks the candidate.
- Every produced CV can be traced back to its group and through it to the `source_url` of every vacancy.

## Key Decisions

- Default source CV: `llms-full.txt` from `index-cv` (`https://cv.tony-m.dev/llms-full.txt`). Reason: it already holds the full CV, structured for AI agents, and is maintained in a separate repository.
- Pipeline split into three independent systems: reader → writer → PDF creator — one epic each (#3, #4, #5). Reason: each stage has its own input and output and can be built and tested on its own.
- Local agent, web access through Playwright with the user's browser session — see `decisions/3-local-agent-playwright-user-session.md`.
- Per-site parsing rules learned from examples — see `decisions/3-site-parsing-rules-from-examples.md`.
- Language: English for all content and documentation.
- Stack: TypeScript on Node 24, npm, Playwright; one module per pipeline stage — see `decisions/6-typescript-node-stack.md`.
- The vacancy reader gives the writer a versioned JSON contract, `vacancy.json`, with common rules for all writer input contracts — see `decisions/8-vacancy-output-contract.md`.
- The vacancy contract holds what the page says; the vacancy analysis of the writer derives the requirements, keywords, industry and the problems of the role. The agent's own knowledge is a proposal the candidate confirms — see `decisions/42-vacancy-analysis-input.md`.
- The candidate profile is one self-contained, versioned JSON file with ids, an origin for every unit and links by id, checked by the schema and then by reference checks — see `decisions/30-candidate-profile-contract.md`.
- One CV per vacancy group; the writer's LLM steps are run by the connected agent under the user's subscription, with one confirmation before writing — see `decisions/34-vacancy-groups-and-writer-pipeline.md`.
- The candidate's answers win over the source CV; every change of the profile is logged and can be undone — see `decisions/48-profile-change-log-and-history.md`.
- The writing prompt is built from the rule cards when it runs, and the writer sees the part of the profile the match names — see `decisions/58-writer-prompts-selection-and-revision.md`.
- Vacancy search: a found list before the group, which the candidate forms; SQLite for what is numerous and searched, files for the rest — see `decisions/75-vacancy-search-storage-and-contracts.md`.
- Vacancy search: free job boards and paid LinkedIn results, a paid run only with an accepted maximum cost, missing data never drops a vacancy — see `decisions/76-collection-sources-cost-and-duplicates.md`.
- Look-alike search: the vacancies of a group are the examples, a model proposes filters and the candidate saves them, code counts the similarity — see `decisions/79-look-alike-search.md`.
- One user interface in the module `app/`, the only module that uses the code of others, through their entry points — see `decisions/77-one-app-module.md`.
- Vacancy reader is one module, `vacancy-reader/`. Its examples (URL, expected text, HTML snapshot) are stored in `vacancy-reader/examples/` with one `index.yaml` — see `decisions/6-vacancy-reader-module.md`.

## Scope

In scope:

- Reading a vacancy from a URL and extracting its description and requirements.
- Searching for vacancies in job sources by the filters of a group, and for more like the vacancies of a group.
- Collecting vacancies into groups and merging their requirements.
- Writing a tailored CV for a group, and a cover letter on request, from the candidate profile, the rules and the vacancies.
- Rendering both into PDF using the CV design sample.

Out of scope:

- Editing the source CV. The index CV is maintained in `index-cv`.
- Submitting applications or contacting employers.

## Open Questions

Open questions are tracked in the epics, not here: #3 (vacancy reader), #4 (writer), #5 (PDF creator). A settled question that changes the approach for other tasks becomes an ADR in `specs/decisions/`.

## Constraints

- The default source CV is ~150 KB of text. The writer must fit the candidate profile, the rules and the vacancy into the model's context, or select the relevant parts first.
- The source CV and the candidate profile are personal data, © Tony Miasoedov. They must not be committed to this repository as test fixtures without the owner's consent.
