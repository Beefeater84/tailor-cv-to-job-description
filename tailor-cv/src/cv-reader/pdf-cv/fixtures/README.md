# PDF fixtures

Invented candidates. The PDFs are printed from the HTML files next to them with headless Chromium (Playwright, `page.pdf({ preferCSSPageSize: true })`); print them again after a change of the HTML.

- `one-column`, `two-column`: ordinary CVs. The first has a word broken over two lines and an address behind a link.
- `injection`: a CV with instructions for a model in its text.
- `no-text.pdf`: a page with only a picture of text. It has no HTML file.
- `encrypted.pdf`: `injection.pdf` protected with a password.
- `one-column.result.json`: what an agent returns for `one-column.pdf`.
