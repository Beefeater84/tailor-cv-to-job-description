import assert from "node:assert/strict";
import { test } from "node:test";
import type { TailoredCv } from "./cv.ts";
import { parseCv } from "./cv.ts";
import { formatPeriod, layoutCv } from "./layout.ts";
import { mailHref, phoneHref, shortUrl, webHref } from "./links.ts";
import { escapeHtml, renderHtml } from "./template.ts";
import { exampleCv, line, toBytes } from "./testing.ts";

const sections = (cv: TailoredCv): string[] =>
  layoutCv(cv)
    .filter(({ kind }) => kind === "section")
    .map(({ spans }) => spans[0]?.text ?? "");

test("the sections follow GEN-06 and a null section is left out", () => {
  assert.deepEqual(sections({ ...exampleCv(), hobbies: [line("Chess")] }), [
    "SUMMARY",
    "COMPETENCIES",
    "SKILLS",
    "EXPERIENCE",
    "PROJECTS",
    "EDUCATION",
    "HOBBIES",
  ]);
  const empty = { ...exampleCv(), competencies: null, skills: null, experience: null, projects: null, education: null };
  assert.deepEqual(sections(empty), ["SUMMARY"]);
});

/** Every value of the CV that is printed as it is, found without the layout. */
function printedTexts(value: unknown, key = ""): string[] {
  const service = ["schema_version", "group_id", "created_at", "usage", "inputs", "sources", "units", "requirements", "job_id", "project_id", "unit", "part", "type"];
  const formatted = ["period", "linkedin", "github", "link"];
  if ([...service, ...formatted].includes(key) || value === null) return [];
  if (typeof value === "string") return [value];
  return Object.entries(value as object).flatMap(([name, child]) => printedTexts(child, name));
}

test("every text of the CV is in the layout, and ids, units and vacancies are not", () => {
  const cv = { ...exampleCv(), hobbies: [line("Chess")] };
  const texts = layoutCv(cv).flatMap(({ spans, right }) => [...spans, ...(right ? [right] : [])].map(({ text }) => text));
  for (const text of printedTexts(cv)) assert.ok(texts.includes(text), text);
  assert.doesNotMatch(renderHtml(layoutCv(cv), "Title"), /mreq-|job-example|prj-|ach-|senior-frontend-shops|jobs\.example\.com|nimbus/);
});

test("the path of a text points to it in cv.json", () => {
  const cv = exampleCv();
  for (const { spans, right } of layoutCv(cv)) {
    for (const { path } of [...spans, ...(right ? [right] : [])]) {
      const value = path.split("/").slice(1).reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], cv);
      assert.notEqual(value ?? null, null, path);
    }
  }
});

test("a list of mostly long items becomes bullets, else it stays on a line", () => {
  const kinds = (skills: string[]): string[] =>
    layoutCv({ ...exampleCv(), skills: skills.map(line) })
      .filter(({ spans }) => spans[0]?.path.startsWith("/skills/"))
      .map(({ kind }) => kind);
  assert.deepEqual(kinds(["TypeScript", "React"]), ["inline"]);
  assert.deepEqual(kinds(["TypeScript", "React", "a".repeat(61)]), ["inline"]);
  assert.deepEqual(kinds(["TypeScript", "a".repeat(61), "b".repeat(61)]), ["bullet", "bullet", "bullet"]);
});

test("periods", () => {
  assert.equal(formatPeriod({ start: "2023-04", end: "present" }), "Apr 2023 – present");
  assert.equal(formatPeriod({ start: "2018", end: "2020-12" }), "2018 – Dec 2020");
  assert.equal(formatPeriod({ start: "2018", end: "2018" }), "2018");
});

test("only http, https, mailto and tel become links", () => {
  assert.equal(webHref("https://example.com/a?b=1"), "https://example.com/a?b=1");
  for (const url of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "data:text/html,x", "file:///c:/x", "example.com", "//example.com"]) {
    assert.equal(webHref(url), null, url);
    assert.equal(shortUrl(url), url);
  }
  assert.equal(shortUrl("https://www.linkedin.com/in/alex/"), "linkedin.com/in/alex");
  assert.equal(mailHref("alex@example.com"), "mailto:alex@example.com");
  assert.equal(mailHref("alex@example.com?bcc=other@example.com"), null);
  assert.equal(phoneHref("+351 (000) 000-000"), "tel:+351000000000");
  assert.equal(phoneHref("call me"), null);
});

test("HTML in a text is escaped and control characters are dropped", () => {
  assert.equal(escapeHtml(`<b onclick="x('y')">&amp;\u0007</b>`), "&lt;b onclick=&quot;x(&#39;y&#39;)&quot;&gt;&amp;amp;&lt;/b&gt;");
  const cv = exampleCv();
  cv.header.contacts.linkedin = `https://example.com/"><img src=x>`;
  cv.skills = [line("</style><script>alert(1)</script>")];
  assert.doesNotMatch(renderHtml(layoutCv(cv), "</title><script>"), /<script|<img/);
});

test("a CV of version 1.x with new keys is read; another version or a broken file is not", () => {
  const newer = { ...exampleCv(), schema_version: "1.7", portrait: "new key", header: { ...exampleCv().header, pronouns: "new" } };
  assert.equal(parseCv(toBytes(newer), "cv.json").cv.schema_version, "1.7");
  assert.throws(() => parseCv(toBytes({ ...exampleCv(), schema_version: "2.0" }), "cv.json"), /reads version 1\.x/);
  assert.throws(() => parseCv(toBytes({ ...exampleCv(), summary: undefined }), "cv.json"), /missing key "summary"/);
  assert.throws(() => parseCv(toBytes({ ...exampleCv(), skills: [] }), "cv.json"), /\/skills/);
  assert.throws(() => parseCv(new TextEncoder().encode("{"), "cv.json"), /is not JSON/);
  assert.throws(() => parseCv(toBytes(null), "cv.json"), /is not a tailored CV/);
});
