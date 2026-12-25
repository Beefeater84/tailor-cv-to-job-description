// Prints CVs of invented candidates with Chromium and reads the files back.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PDFDocument, rgb, StandardFonts, TextRenderingMode, setTextRenderingMode } from "pdf-lib";
import { createPdf } from "./create.ts";
import type { TailoredCv } from "./cv.ts";
import { readPdf } from "./pdf-content.ts";
import { printHtml } from "./print.ts";
import { reportViolations } from "./report.ts";
import type { PdfReport } from "./report.ts";
import { cvWithJobs, exampleCv, line, toBytes } from "./testing.ts";

const create = (cv: TailoredCv, maxPages = 1): ReturnType<typeof createPdf> => createPdf(toBytes(cv), { maxPages });
const textOf = (report: PdfReport, path: string): PdfReport["texts"][number] => {
  const found = report.texts.find((text) => text.path === path);
  assert.ok(found, path);
  return found;
};

test("the example of the contract gives a PDF that passes the checks", async () => {
  const { pdf, report } = await create(exampleCv());
  assert.equal(report.text.matches_cv, true);
  assert.equal(report.pdf.page_count, 1);
  assert.equal(report.pdf.image_count, 0);
  assert.ok(pdf.length < 2_500_000);
  assert.ok(report.pdf.fonts?.every(({ name, embedded }) => embedded && name.startsWith("Carlito")));
  assert.equal(report.hidden_text.in_pdf, null);
  assert.equal(report.top_third.header, "whole");
  assert.equal(report.top_third.summary, "whole");
  assert.equal(report.top_third.latest_job?.page, 1);

  // The stored example of the report is this one; hashes, size and time differ from run to run.
  const stable = (value: PdfReport): PdfReport => ({
    ...value,
    created_at: "",
    cv: { ...value.cv, sha256: "" },
    pdf: { ...value.pdf, sha256: "", size_bytes: 0 },
  });
  const stored = JSON.parse(readFileSync(new URL("../contract/examples/pdf-report.json", import.meta.url), "utf8")) as PdfReport;
  assert.deepEqual(reportViolations(stored), []);
  assert.deepEqual(stable(report), stable(stored));
});

test("one column (LAYOUT-01): the text of the file runs down the page and never back up", async () => {
  const { pdf } = await create(cvWithJobs(8, 5));
  const { chars } = await readPdf(pdf);
  chars.forEach((char, i) => {
    const previous = chars[i - 1];
    if (previous?.page === char.page) assert.ok(char.baseline >= previous.baseline - 1, `${char.text} on page ${char.page}`);
  });
});

test("metadata is the title and the author, without the tools, the group or the vacancies", async () => {
  const { pdf } = await create(exampleCv());
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  assert.equal(document.getTitle(), "Alex Example - Senior Frontend Engineer");
  assert.equal(document.getAuthor(), "Alex Example");
  assert.equal(document.getCreator(), undefined);
  assert.equal(document.getProducer(), undefined);
  assert.equal(document.getSubject(), undefined);
  assert.equal(document.getKeywords(), undefined);
  // Saved without compressed object streams, the whole structure of the file can be searched.
  const raw = Buffer.from(await document.save({ useObjectStreams: false })).toString("latin1");
  assert.doesNotMatch(raw, /HeadlessChrome|Skia|pdf-lib|senior-frontend-shops|nimbus|paperlane/i);
});

test("a typical CV fits, and its line counts are reported", async () => {
  const { report } = await create(cvWithJobs(3, 4));
  assert.deepEqual(report.page_limit, { max_pages: 1, fits: true, excess: null });
  assert.equal(textOf(report, "/experience/0/bullets/0/text").lines, 2);
  assert.equal(textOf(report, "/experience/0/intro/text").lines, 1);
  assert.equal(textOf(report, "/summary/0/text").lines, 1);
  assert.equal(textOf(report, "/education/0/title").lines, 1);
});

test("a CV that is too long is printed whole and reported with by how much", async () => {
  const cv = cvWithJobs(8, 5);
  const { report } = await create(cv);
  assert.equal(report.page_limit.fits, false);
  const { excess } = report.page_limit;
  assert.ok(excess && excess.pages === report.pdf.page_count - 1 && excess.lines > 0 && excess.words > 0 && excess.height_mm > 0);
  assert.ok(excess.free_mm >= 0 && excess.free_mm < report.pdf.page_height_mm);
  assert.equal(report.text.matches_cv, true);
  assert.equal(report.text.smallest_font_pt, 9);
  assert.equal(report.page_breaks.stranded_headings, null);
  const wider = await create(cv, 3);
  assert.deepEqual(wider.report.page_limit, { max_pages: 3, fits: true, excess: null });
});

test("headings stay with their content wherever the page ends", async () => {
  for (const bullets of [1, 2, 3, 4]) {
    const { report } = await create(cvWithJobs(9, bullets));
    assert.equal(report.page_breaks.stranded_headings, null, `${bullets} bullets`);
    assert.equal(report.text.matches_cv, true);
  }
});

test("a nearly empty last page is reported", async () => {
  const cv = { ...cvWithJobs(3, 5), projects: null, education: null };
  let report = (await create(cv)).report;
  // Adds one line at a time until the text goes over to a second page.
  for (let extra = 1; report.pdf.page_count === 1 && extra < 20; extra++) {
    cv.experience = [...(cv.experience ?? []), { type: "line", period: null, text: `Older work ${extra}`, units: ["person"] } as never];
    report = (await create(cv)).report;
  }
  assert.equal(report.pdf.page_count, 2);
  assert.equal(report.page_breaks.last_page.nearly_empty, true);
  assert.ok(report.page_breaks.last_page.lines <= 2);
});

test("null sections and contacts are left out", async () => {
  const cv = exampleCv();
  cv.header.location = { ...cv.header.location, city: null, time_zone: null, work_format: null };
  cv.header.contacts = { ...cv.header.contacts, phone: null, email: null, linkedin: null, github: null };
  const { report } = await create({ ...cv, competencies: null, skills: null, experience: null, projects: null, education: null, hobbies: null });
  assert.equal(report.text.matches_cv, true);
  assert.equal(report.top_third.latest_job, null);
  assert.equal(report.pdf.links, null);
  assert.deepEqual(
    report.texts.map(({ path }) => path),
    ["/header/name", "/header/title/text", "/summary", ...[0, 1, 2, 3].map((i) => `/summary/${i}/text`)],
  );
});

test("long words, long addresses, other alphabets and HTML are printed whole", async () => {
  const cv = exampleCv();
  cv.header.name = "Žofie Παπαδοπούλου Иванова";
  cv.header.title = line("<b>Engineer</b> & \"Lead\" <script>alert(1)</script>");
  cv.header.contacts.linkedin = `https://www.linkedin.com/in/${"very-long-name-".repeat(14)}x`;
  cv.header.contacts.github = "javascript:alert(1)";
  cv.skills = [line("Tiếng Việt"), line("€ 5"), line("office fi fl ffi"), line("non\u2011breaking"), line("w".repeat(300))];
  cv.projects = (cv.projects ?? []).map((project) => ({ ...project, link: `https://example.com/${"segment/".repeat(40)}` }));
  const { report } = await create(cv);
  assert.deepEqual(report.text.differences, null);
  assert.equal(report.hidden_text.in_pdf, null);
  assert.deepEqual(report.text.unlinked, [{ path: "/header/contacts/github", text: "javascript:alert(1)" }]);
  assert.ok(!report.pdf.links?.some((link) => link.startsWith("javascript")));
  assert.ok((textOf(report, "/header/contacts/linkedin").lines ?? 0) > 1);
});

test("invisible characters of the CV are reported", async () => {
  const cv = exampleCv();
  cv.skills = [line("Type\u200bScript\u200b"), line("A\u{E0041}\u{E0042}")];
  const { report } = await create(cv);
  assert.deepEqual(report.hidden_text.invisible_characters, [
    { path: "/skills/0/text", character: "U+200B", count: 2 },
    { path: "/skills/1/text", character: "U+E0041", count: 1 },
    { path: "/skills/1/text", character: "U+E0042", count: 1 },
  ]);
});

test("hidden text in a PDF is found, with the reason", async () => {
  const document = await PDFDocument.create();
  const page = document.addPage([600, 800]);
  const font = await document.embedFont(StandardFonts.Helvetica);
  const draw = (text: string, y: number, options = {}): void => page.drawText(text, { x: 50, y, size: 12, font, ...options });
  draw("plain", 700);
  draw("white", 680, { color: rgb(1, 1, 1) });
  draw("faint", 660, { opacity: 0.05 });
  draw("small", 640, { size: 1 });
  draw("beyond", 620, { x: 700 });
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
  draw("unseen", 600);
  const content = await readPdf(await document.save());
  assert.deepEqual(
    new Set(content.hidden.map(({ reason, text }) => `${reason}: ${text}`)),
    new Set(["low_contrast: white", "transparent: faint", "tiny: small", "outside_page: beyond", "invisible_mode: unseen"]),
  );
  assert.deepEqual(content.fonts, [{ name: "Helvetica", embedded: false }]);
});

test("rendering runs no script and loads nothing", async () => {
  let requests = 0;
  const server = createServer((_, response) => {
    requests++;
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}/x`;
    const pdf = await printHtml(
      `<p id="a">before</p><img src="${url}"><link rel="stylesheet" href="${url}"><iframe src="${url}"></iframe><script>document.getElementById("a").textContent = "after"</script>`,
    );
    const { chars } = await readPdf(pdf);
    assert.equal(chars.map(({ text }) => text).join("").trim(), "before");
    assert.equal(requests, 0);
  } finally {
    server.close();
  }
});
