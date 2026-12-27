# Tailor CV

An AI agent that helps tailor a CV to a job opening. It runs in [Claude Code](https://claude.com/claude-code) on your own computer.

Русская версия: [README.ru.md](README.ru.md).

## What works now (v0.1.0)

- **Check a CV against the writing rules.** Give Claude Code your CV, and it checks it against the rules in [`tailor-cv/rules/`](tailor-cv/rules/README.md) (header, summary, skills, experience, gaps, projects, education, general rules) and the style rules in [`tailor-cv/style/`](tailor-cv/style/README.md) (signs of AI writing). You get a list of what breaks a rule, why it matters to a recruiter, and how to fix it.
- **Check a CV against a vacancy.** Add a link to a vacancy, and the check also covers how well the CV fits it: its requirements and keywords.
- **Read a vacancy by URL.** The vacancy reader opens the page, extracts the title, the company and the job description, and saves them as Markdown. See [`vacancy-reader/README.md`](vacancy-reader/README.md).
- **Write a CV for a vacancy or a group of similar vacancies.** Claude Code reads the vacancies, shows what they ask for and what your experience covers, asks you once about what is missing, and writes a tailored CV from your facts. Add a vacancy later, and it updates the CV. See [`tailor-cv/README.md`](tailor-cv/README.md#writing-a-cv).
- **Print a tailored CV as a PDF.** The PDF creator turns a tailored CV in the project's format (`cv.json`) into a one-column PDF and reports what is in it. See [`pdf-creator/README.md`](pdf-creator/README.md).
- **Check the written CV automatically.** Every line is compared with your facts and the writing rules, weak lines are rewritten, the signs of AI writing are taken out, and you get a score to compare versions, with the questions that are left. A CV that says more than your facts is not printed. See [`tailor-cv/README.md`](tailor-cv/README.md#checking-a-cv).
- **Work in the browser.** `npm run ui` in `app/` opens a local page: make groups, search for vacancies, see which ones fit you best and which skills they ask for, take the ones you like, and see the CVs. A button there starts Claude Code for a group. See [`app/README.md`](app/README.md).
- **Search for vacancies.** Set filters for a group (titles, countries, work format and more), and the search collects vacancies from the public job boards of companies for free, and from LinkedIn through the paid service Apify. A paid search shows its maximum cost and starts only when you accept it. The easiest way is the page in the browser ([`app/README.md`](app/README.md)); commands work too, see [`vacancy-search/README.md`](vacancy-search/README.md).
- **Find similar vacancies.** Put one to five vacancies you like into a group, and Claude Code proposes filters to find more like them. You check and save them. After the search, the most similar vacancies come first. See [`app/README.md`](app/README.md#find-similar-vacancies).

Not yet: the cover letter.

## Install on Windows

You need a Claude account with a Pro or Max plan (or an Anthropic Console account) to use Claude Code.

Open **PowerShell** (Start menu → type "PowerShell") and run the steps one by one.

### 1. Git and Node.js

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
```

Close PowerShell and open it again, so it sees the new programs. Check:

```powershell
git --version
node --version   # must be v24 or later
```

### 2. Claude Code

```powershell
irm https://claude.ai/install.ps1 | iex
```

Open PowerShell again and run `claude`. It asks you to log in with your Claude account in the browser. Then type `/exit`.

If you prefer an editor, install [VS Code](https://code.visualstudio.com/) and the "Claude Code" extension: it works the same way.

### 3. Get the project

```powershell
cd $HOME\Documents
git clone https://github.com/Beefeater84/tailor-cv-to-job-description.git tailor-cv
cd tailor-cv
```

### 4. Set up the vacancy reader

Needed only to read vacancies by URL.

```powershell
cd vacancy-reader
npm ci
npm run setup
cd ..
```

`npm run setup` downloads a browser (Chromium) for reading vacancy pages. It takes a few minutes.

Optional: an Anthropic API key lets the reader handle sites it has no rule for (today only careers-page.com has one). Copy `vacancy-reader\.env.example` to `vacancy-reader\.env` and put the key after `ANTHROPIC_API_KEY=`. Without a key, Claude Code reads such a page itself.

### 5. A folder for your CV

```powershell
mkdir my-cv
```

Put your CV there as a PDF (in Word: File → Save As → PDF) or as a Markdown or text file. The folder `my-cv/` is ignored by git, so your CV never leaves your computer through this project.

### 6. The page in the browser

Optional: groups, vacancy search and CVs on one local page.

```powershell
cd app; npm ci; cd ..
cd tailor-cv; npm ci; cd ..
cd vacancy-search; npm ci; cd ..
cd app
npm run ui
```

It also needs step 4. Then open <http://127.0.0.1:4781/>. The whole way from a new group to a CV: [`app/README.md`](app/README.md).

## Use

Start Claude Code in the project folder:

```powershell
cd $HOME\Documents\tailor-cv
claude
```

Then write what you need in plain words, in any language.

**Check a CV against the rules:**

> Check my CV my-cv/cv.pdf against the writing rules. Write the report to my-cv/report.md.

**Check a CV against a vacancy:**

> Check my CV my-cv/cv.pdf against the rules and against this vacancy: https://…

**Read a vacancy:**

> Read this vacancy: https://…

**Write a CV for vacancies** (once before: `cd tailor-cv`, `npm ci`, `cd ..\pdf-creator`, `npm ci`, `npm run setup`, `cd ..`):

> Read my CV my-cv/cv.pdf into the profile.

> Write a CV for these vacancies, group "Senior backend": https://… https://… https://…

> Add this vacancy to the group "Senior backend" and update the CV: https://…

You get one message to confirm: the requirements, what your experience covers, the gaps, and questions. Any question can be skipped. Your answers are kept for the next CV.

**Fix the CV:**

> Rewrite my summary by the rules. Use only facts from my CV and ask me about anything that is missing.

The agent never invents experience: when a rule needs a fact that is not in your CV (a number, a result, a time zone), it asks you.

### Update

```powershell
cd $HOME\Documents\tailor-cv
git pull
cd vacancy-reader
npm ci
cd ..
```

Run `npm ci` the same way in every other folder you have set up (`app`, `tailor-cv`, `vacancy-search`, `pdf-creator`).

## How the full agent will work

```
vacancy URLs, collected into a group
  → Vacancy reader   → vacancy.json for each vacancy
  → Writer           + your profile (from your full CV)
                     + CV rules
  → Validator, humanizer: facts, rules, style → report.json
  → PDF creator      + CV design sample
                     → CV.pdf for the group
```

## Project docs

- [specs/mission.md](specs/mission.md): vision, business rules, scope, open questions
- [specs/tech-stack.md](specs/tech-stack.md): stack, data flow, checks
- [tailor-cv/README.md](tailor-cv/README.md): writing rules, contracts, vacancy groups, style
- [vacancy-reader/README.md](vacancy-reader/README.md): the vacancy reader
- [pdf-creator/README.md](pdf-creator/README.md): the PDF creator
- [vacancy-search/README.md](vacancy-search/README.md): the vacancy search
- [app/README.md](app/README.md): the page in the browser
- Tasks: [GitHub Issues](https://github.com/Beefeater84/tailor-cv-to-job-description/issues) and the project board
