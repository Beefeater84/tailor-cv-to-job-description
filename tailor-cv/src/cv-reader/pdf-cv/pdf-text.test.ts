// The text of a PDF: reading order of one and two columns, and files that cannot be read.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { extractPdfText, PdfTextError } from "./pdf-text.ts";

const fixture = (name: string): Promise<Uint8Array> => readFile(new URL(`./fixtures/${name}.pdf`, import.meta.url));

type Line = [x: number, y: number, text: string];

/** A minimal PDF that draws the lines in the given order, one list for each page. */
function makePdf(pages: Line[][]): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((lines, i) => {
    const content = lines.map(([x, y, text]) => `BT /F 10 Tf ${x} ${y} Td (${text}) Tj ET`).join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  });
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const start = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

function inOrder(text: string, parts: string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    assert.ok(at >= 0, `"${part}" is not after the parts before it in:\n${text}`);
    from = at + part.length;
  }
}

test("one column is read top to bottom, with the addresses of links at the end", async () => {
  const { text, pages, warnings } = await extractPdfText(await fixture("one-column"));
  assert.deepEqual([pages, warnings], [1, []]);
  inOrder(text, [
    "MIRA HOLT\nSenior Frontend Engineer\n",
    "Northwind Logistics Mar 2021 – Present\nSenior Frontend Engineer\nLead the front-end",
    "the refer-\nence data.\nReview code",
    "Blue Fern Studio 06/2018 – 02/2021\nFrontend Developer\n",
    "Languages\nPortuguese (native)",
    "Links in the file:\nhttps://www.linkedin.com/in/mira-holt-example\n",
  ]);
});

test("two columns are read one after the other", async () => {
  const { text, warnings } = await extractPdfText(await fixture("two-column"));
  assert.deepEqual(warnings, []);
  inOrder(text, [
    "Oskar Lindqvist\nData Engineer\n",
    "Contact\noskar@example.com\n+46 555 0123\n",
    "Skills\nPython\nAirflow\nPostgreSQL\ndbt\nLanguages\n",
    "Long-distance cycling\nExperience\n",
    "Data Engineer, Harbour Bank\n2022 – present\nRun the nightly",
  ]);
});

const LEFT = Array.from({ length: 12 }, (_, i): Line => [40, 700 - i * 17, `Left line ${i + 1}`]);
const RIGHT = Array.from({ length: 16 }, (_, i): Line => [250, 700 - i * 13, `Right line ${i + 1} with more text`]);

test("columns the file mixes line by line are put in order by position", async () => {
  const mixed = [...LEFT, ...RIGHT].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const header: Line = [40, 740, "The name of the candidate in a line over the whole width of both columns"];
  const { text, warnings } = await extractPdfText(makePdf([[header, ...mixed]]));
  assert.equal(text, `${[header, ...LEFT, ...RIGHT].map((line) => line[2]).join("\n")}\n`);
  assert.match(warnings.join(), /Page 1: the file mixes two columns/);
});

test("dates beside the lines they belong to stay with them", async () => {
  const lines = Array.from({ length: 10 }, (_, i): Line[] => [
    [40, 700 - i * 40, `20${10 + i} - 20${11 + i}`],
    [160, 700 - i * 40, `Company ${i + 1}`],
    [160, 685 - i * 40, `Title ${i + 1}`],
  ]).flat();
  const { text, warnings } = await extractPdfText(makePdf([lines]));
  assert.deepEqual(warnings, []);
  inOrder(text, ["2010 - 2011 Company 1\nTitle 1\n2011 - 2012 Company 2\nTitle 2\n"]);
});

test("a page without text is a warning, a file without text is an error", async () => {
  const { pages, warnings } = await extractPdfText(makePdf([LEFT, []]));
  assert.equal(pages, 2);
  assert.match(warnings.join(), /No text on page 2/);
  const noText = { name: "PdfTextError", message: /no text layer.*OCR/ };
  await assert.rejects(extractPdfText(await fixture("no-text")), noText);
  await assert.rejects(extractPdfText(makePdf([[[40, 40, "Page 1"]]])), noText);
});

test("encrypted, broken and too long files are errors with a reason", async () => {
  await assert.rejects(extractPdfText(await fixture("encrypted")), { name: "PdfTextError", message: /password/ });
  await assert.rejects(extractPdfText(Buffer.from("just notes")), { name: "PdfTextError", message: /damaged/ });
  const cut = (await fixture("one-column")).subarray(0, 2000);
  await assert.rejects(extractPdfText(cut), PdfTextError);
  const long = Array.from({ length: 40 }, (_, i): Line => [40, 780 - i * 15, "x".repeat(100)]);
  await assert.rejects(extractPdfText(makePdf(Array.from({ length: 20 }, () => long))), { message: /over the limit of 60000 characters/ });
});
