# pdf-creator

The last stage of the pipeline (epic "PDF creator" (#5)): it prints the tailored CV into a PDF and reports what is in the finished file.

- **Input:** `cv.json`, the tailored CV of the writer. Its contract is [`tailor-cv/contract/cv.schema.json`](../tailor-cv/contract/cv.schema.json), described in [`writer.md`](../tailor-cv/contract/writer.md#tailored-cv-cvjson).
- **Output:** `CV.pdf` and `pdf-report.json`, facts about the PDF for the validator (#59). Its contract is described in [`contract/README.md`](contract/README.md).

The module imports no code from `tailor-cv/`. It reads the schema file, accepts every 1.x version and ignores unknown keys.

## Use

```bash
cd pdf-creator && npm ci
npm run setup        # once: downloads Chromium
npm run pdf -- <cv.json> <folder> [--max-pages <n>]
npm run pdf -- ../tailor-cv/contract/examples/data/groups/senior-frontend-shops/cv.json out
```

- Relative paths start in `pdf-creator/`. The two files replace older ones in the folder; no other file is touched. `out/` is gitignored.
- `--max-pages`: pages the CV may take, 1 by default. The writing rules set no limit; one page is the length of the approved design sample.
- A CV that does not fit is printed whole, at the same size, and reported with the pages, lines, words and millimetres over the limit.
- What a person should look at is printed as `warning:` lines. Exit codes: 0 the files are written, with or without warnings; 1 no PDF (a broken `cv.json`, no browser, a file open in another program); 2 wrong arguments.

## Layout

One column on A4 without pictures (LAYOUT-01, LAYOUT-02, comments in the epic). The look is in `src/template.ts`, the order and form of the texts in `src/layout.ts`.

- The sections follow GEN-06 under the names of GEN-04. A section that is `null` is left out.
- A job with one position has its dates beside the company. With several positions each one has its own dates.
- Competencies, skills and hobbies are one run of items separated by "·". When most items are longer than 60 characters, the list becomes bullets.
- Dates are printed as `Apr 2023 – present` or `2018`.
- Web addresses are printed without `https://` and `www.`, so that they survive when only the text is read. Only `http`, `https`, `mailto` and `tel` become links; another address stays plain text and is reported.
- Headings stay on the page of their content, and a bullet is not split between pages.

**Font:** Carlito, which has the widths of Calibri, from the package `@fontsource/carlito` (SIL Open Font License 1.1, which allows bundling and embedding). It covers Latin, Greek, Cyrillic and Vietnamese. Ligatures are off, because some programs read them as one wrong letter.

**Rendering** runs without JavaScript and without network; every text is escaped. The metadata of the file is the title "name - job title" and the author, nothing else but the dates.

## Code

| File in `src/` | Does |
|---|---|
| `cv.ts` | Checks `cv.json` |
| `layout.ts`, `links.ts` | The CV as rows of text in print order; safe links |
| `template.ts`, `print.ts` | HTML and CSS; Chromium and the metadata |
| `pdf-content.ts` | Reads the finished PDF with pdf.js: text with positions, fonts, links, hidden text |
| `compare.ts`, `report.ts` | The text of the PDF against the CV; `pdf-report.json` |
| `create.ts`, `cli.ts`, `files.ts` | All steps together; the command line; writing the files |

## Known limits

- Other alphabets use a font of the computer, so the look depends on it. Chinese, Japanese, Arabic and Hebrew text may be extracted with other characters or in another order than in the CV; the report then shows the difference.
- Text covered by a picture or a shape is not recognised as hidden. The template draws neither.
- The page is always A4, and the section names and months are English.
