# PDF report contract: `pdf-report.json`

Facts about a finished `CV.pdf`, for the validator (#59) and the groups page (#60). The PDF creator measures, the validator judges (ADR `specs/decisions/43-validator-checks-and-score.md`).

- **File:** `pdf-report.json`, beside `CV.pdf`.
- **Schema:** [`pdf-report.schema.json`](pdf-report.schema.json). Every key has a description there.
- **Example:** [`examples/pdf-report.json`](examples/pdf-report.json), made from the example of the tailored CV.

## Rules

- `schema_version` is `MAJOR.MINOR`. A consumer checks the major version only and ignores unknown keys, so it must not use the schema as it is: the schema describes what this version writes, and it rejects both.
- Every key is present. `null` means no value or nothing found. A list is never empty.
- The report belongs to one pair of files. It is stale when `cv.sha256` is not the SHA-256 of the bytes of `cv.json`, or `pdf.sha256` not that of `CV.pdf`.
- `path` is a JSON pointer into `cv.json`, for example `/experience/0/bullets/1/text`. Only texts that `cv.json` has are listed.
- Heights are in millimetres from the top of the page.

## Where a check finds its facts

| Check | Keys |
|---|---|
| LAYOUT-03: real text | `text.matches_cv`, `text.differences`, `pdf.image_count`, `pdf.fonts` |
| LAYOUT-03: under 2.5 MB | `pdf.size_bytes` |
| GEN-05: header and summary in the top third | `top_third.header`, `top_third.summary`: `whole`, `partly` or `none` |
| GEN-05: where the most recent job starts | `top_third.latest_job`: `page`, `top_mm`; the third ends at `top_third.height_mm` |
| GEN-11: hidden or tiny text | `hidden_text.in_pdf`, `hidden_text.invisible_characters`, `text.smallest_font_pt` |
| Line counts of SUM-01, EXP-03, GEN-04 | `texts[].lines`, found by `path` |
| EDU-02: one line per entry | `texts[].lines` and `texts[].top_mm` of the texts of the entry, see below |
| Length, and the excess for the writer | `page_limit` |
| Page ends | `page_breaks.stranded_headings`, `page_breaks.last_page` |

- **Lines of a group of texts.** The texts of one education entry can share a line, and a long title pushes the institution to the next one while each text still has one line. The entry takes one line when `lines` is 1 for all its texts and their `top_mm` differ by less than 1 mm. Add up the lines only of texts that stand below each other, such as the lines of the summary.
- **`page_limit.excess`**: `height_mm` is the height of the text over the limit. About `height_mm` minus `free_mm` has to go, because part of the free space of the last allowed page can be used again.
- **`text.matches_cv`** compares all printed texts in order, with the headings, dates and separators. Whitespace, a word broken at the end of a line and invisible characters do not count. After a difference the comparison goes on, so the other texts still have their places.
- **`null` in `texts`, `header`, `summary` or `latest_job`** means that a text was not found in the PDF, or that the CV has none.
- **`invisible_characters`** come from `cv.json`: the PDF may drop them. Some scripts and emoji need such characters, so not each one is a trick.
