# app

The page of the project in your browser. Here you make a group of similar vacancies, search for vacancies, take the ones you like and get a CV for them.

## Install

You need Node 24 or later and Claude Code, see the [main README](../README.md#install-on-windows). Run `npm ci` in each of these folders. From the root of the project:

```powershell
cd app; npm ci; cd ..
cd tailor-cv; npm ci; cd ..
cd vacancy-reader; npm ci; npm run setup; cd ..
cd vacancy-search; npm ci; cd ..
cd pdf-creator; npm ci; npm run setup; cd ..
```

`npm run setup` downloads a browser, which takes a few minutes. It is needed to read vacancy pages and to make the PDF. Run `npm ci` again after an update of the project.

## Start

```powershell
cd app
npm run ui
```

Open <http://127.0.0.1:4781/> in the browser. Stop the server with Ctrl+C in its window.

| Option | Does |
|---|---|
| `npm run ui -- --port <port>` | Another port; `0` takes any free one. The variable `TAILOR_CV_UI_PORT` does the same. |
| `npm run ui -- --data <folder>` | Another data folder. The default is `data/` of the project, or the variable `TAILOR_CV_DATA`. |
| `npm run ui -- --runs <folder>` | Another folder of reader runs. The default is `vacancy-reader/runs/`, or the variable `VACANCY_READER_UI_RUNS_DIR`. |

## From a new group to a CV

1. **Your profile, once.** Start `claude` in the folder of the project and write: "Read my CV my-cv/cv.pdf into the profile."
2. **New group.** Type a name, for example "Senior Frontend", and press **Create**.
3. **Filters.** Enter at least one job title, one per line or with commas. Put a title that has a comma in quotes: `"Director, Engineering"`. Add countries, work format and more if you want. Press **Save filters**. This costs nothing. If you know a vacancy that is just right, you can start from it instead, see [Find similar vacancies](#find-similar-vacancies).
4. **Search.** Press **Search the free sources**. The search goes on even when you close the page.
5. **Pick.** The best ones come first, see [Which vacancies to take](#which-vacancies-to-take). In **Found vacancies**, read the texts, then press **Take** or **Hide**. A CV works best for 3 to 5 similar vacancies. You can also add vacancies by their addresses, or pick saved ones. If a vacancy is already saved, for example because you added it by its address, the saved copy is used.
6. **CV.** Press **Open Claude Code**. A terminal window opens (on Windows; elsewhere the page shows the command to run). Answer the questions there. The page follows and shows the requirements, then the CV with its PDF.

To delete a group, press **Delete** and type its name. Its CV, filters and found vacancies go. The vacancies you took stay saved, and the record of what searches cost stays too. If you paid for a search and have not got its results, the page warns you: they are lost with the group.

## Find similar vacancies

When the group has at least one vacancy, the page can propose filters from it. 3 to 5 similar vacancies work best.

1. Add the vacancies you like to the group: by address, from the saved ones, or with **Take**.
2. Under **Search**, press **Find similar to these vacancies**. Claude Code opens in its own window and uses your Claude subscription. It reads the newest 5 at most.
3. The proposal comes into the filter form by itself. Each filter says why it is set, or why it stays open. A filter you saved before is kept where the proposal leaves it open. Where the proposal replaces it, you see what it was. If you are typing in the form, the proposal waits, and you decide when to see it.
4. Change what you like. The proposal does not set the number of vacancies or their age: these are yours. Press **Save filters**, or **Discard**. Nothing is saved and no search starts without you.
5. Search as usual.

If the vacancies have little in common, the page names them: the filters will be broad. If you change the group later, the page says that the proposal is from before. You can still use it.

**Most similar first** in **Found vacancies** puts the closest ones on top. The page chooses this order when your filters came from a proposal. Each row says what it shares and with which vacancy, for example "Very similar to Full-Stack Engineer, Acorn: TypeScript, MCP, LLM evaluation". This is counted by the program, for free. It does not say that the vacancy suits you: that is the line above it.

If you have closed the window of Claude Code, press **The window is closed**. Then you can start again at once. After 10 minutes without a sign of work, the page also lets you start again by itself.

Without the page: start `claude` in the folder of the project and write "Propose filters from the vacancies of the group Senior Frontend." To see the most similar found vacancies, run `npm run similar:list -- <group-id>` in `app/`.

## Which vacancies to take

With a profile, **Found vacancies** starts with the best fit. You can also order the list by similarity, by date or by company. Without a profile the list is by date.

**Estimate.** Every vacancy gets one at once, for free. The program compares the names of skills, the title, the country, the language and the years with your profile. "Many skills in common" is not a judgement: nobody has read the text yet.

**Reading by Claude.** Press **Read the best 20 with Claude Code**. Claude Code opens in its own window and uses your Claude subscription. It reads the texts and says "Good fit", "Possible" or "Poor fit", with a short reason. The results come to the page by themselves. If the vacancy or your profile changes later, the page says that the reading is from before the change. An update of this program can do the same. Press the button again to renew it.

**Read** in a row opens the vacancy. Above its text you see what your profile covers, what is not in it, and conditions such as the country or a language. **Check this** means that your profile does not say it. Your right to work in a country is always such a point.

**What these vacancies ask for** counts the skills in all found vacancies that are not hidden, and shows which ones your profile has. With fewer than 10 vacancies the numbers mean little.

"Not in your profile" does not mean that you cannot do it. If you have the skill, start `claude` in the folder of the project and write, for example: "Add to my profile: I have worked with GraphQL at Acorn."

While you work in the list, its rows stay where they are. New results wait behind a button above the list.

The same with commands, from `app/`: `npm run rank:list -- <group-id>` and `npm run rank:map -- <group-id>`. With `--read`, `rank:list` shows only what Claude has read.

Vacancies that Claude Code is reading are kept for its window for up to an hour, and nobody else gets them. If you have closed that window, press **The window is closed** on the page: this gives them back at once. The command `npm run rank:drop -- "<work-folder>"` does the same. Give the full path of the folder. It is in `data/work/`, and its name starts with `assessment-<group-id>-`.

## Paid search

The free sources are the job pages of companies. LinkedIn is searched through the paid service [Apify](https://apify.com), and the money is taken from your Apify account.

**The key.** Copy `vacancy-search/.env.example` to `vacancy-search/.env` and put your Apify token after `APIFY_TOKEN=`. The page does not read it and never shows it.

**The cost.** The price depends on the limit, the number of vacancies in your filters. Seeing the price costs nothing. The page shows the most the search can cost, and the button has this sum on it, for example "Search LinkedIn, up to ..." with the amount. Money is spent only when you press it. If the price has become higher, nothing starts. A price is good for one search: after another search or a change of the filters, also in another tab, check it again. If a paid search broke off, get its results first: that costs nothing more.

More about sources and costs: [`vacancy-search/README.md`](../vacancy-search/README.md).

## Reader runs

**Vacancy reader runs** at the top of the page (<http://127.0.0.1:4781/runs>) lists every time a vacancy page was read by its address. You see the status, the site, whether the site has a rule and how the vacancy was extracted. You can group by site and filter by status. The filter "Sites without a rule" shows which rules to add next.

Open a run to see its details, errors and files. Files open as plain text, so a saved page is never run. These pages change nothing.

## For developers

The server answers only on your computer (`127.0.0.1`). `app/` is the only module that uses the code of other modules, through their `index.ts` files. Why: [`specs/decisions/77-one-app-module.md`](../specs/decisions/77-one-app-module.md). How vacancies are ranked, and why: [`specs/decisions/78-ranking-and-market-map.md`](../specs/decisions/78-ranking-and-market-map.md). The search for similar vacancies: [`specs/decisions/79-look-alike-search.md`](../specs/decisions/79-look-alike-search.md).

Checks, from `app/`: `npm run typecheck`, `npm run lint`, `npm test`. The tests work offline and never call a paid source.
