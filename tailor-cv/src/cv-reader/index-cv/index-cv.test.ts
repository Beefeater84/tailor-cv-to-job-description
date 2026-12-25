// Index CV reader on a synthetic CV (`fixtures/llms-full.txt`, an invented candidate) and on broken variants of it.
// Cases:
// - every block of the format reaches the profile; blocks the format does not have are null and "missing";
// - nothing is lost: every fact line of the source is in the profile or in `unmapped`, and every quote is verbatim;
// - the same input gives the same output, also with Windows line endings and a byte order mark;
// - malformed parts are reported, not guessed: period, role, company, skill, project list, work format, contacts;
// - a text that is not an index CV is rejected.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { CandidateProfile } from "../../contract/index.ts";
import { IndexCvFormatError, readIndexCv } from "./index.ts";
import type { ReadCv } from "./index.ts";
import { normalizeText } from "./document.ts";
import { slugify } from "./ids.ts";
import { itemText, parseBlocks, plainText } from "./markdown.ts";
import { mergePeriods, parsePeriod, parseRoles } from "./period.ts";

const FIXTURE = normalizeText(await readFile(new URL("fixtures/llms-full.txt", import.meta.url), "utf8"));
const OPTIONS = { location: "https://cv.example.com/llms-full.txt", readAt: "2026-06-01T10:00:00.000Z" };

const read = (text: string): ReadCv => readIndexCv(text, OPTIONS);

/** The fixture with one part replaced; fails when the part is not there. */
function broken(part: string, replacement: string): ReadCv {
  assert.ok(FIXTURE.includes(part), `the fixture has no ${JSON.stringify(part)}`);
  return read(FIXTURE.replaceAll(part, () => replacement));
}

const statusOf = ({ coverage }: ReadCv, block: string): string | undefined =>
  coverage.blocks.find((entry) => entry.block === block)?.status;

const achievementsOf = (profile: CandidateProfile, project: string) =>
  (profile.achievements ?? []).filter((achievement) => achievement.project === project);

const job = (profile: CandidateProfile, id: string) => {
  const found = profile.jobs?.find((entry) => entry.id === id);
  assert.ok(found, `no job ${id}`);
  return found;
};

test("the header gives the name, contacts, location and work formats; the title comes from the most recent job", () => {
  const { person, contacts, search } = read(FIXTURE).profile;
  assert.equal(person.name, "Mira Example");
  assert.equal(person.level, "Senior");
  assert.equal(person.title, "Platform Engineer");
  assert.deepEqual(
    [contacts.email, contacts.linkedin, contacts.github, contacts.phone],
    ["mira@example.com", "https://www.linkedin.com/in/mira-example/", "https://github.com/mira-example", null],
  );
  assert.equal(search.current_city, "Tampere, Finland");
  assert.deepEqual(search.work_formats, ["remote", "hybrid"]);
  assert.equal(search.relocation, "Open to relocation? Yes, inside the EU.");
  assert.deepEqual([search.target_roles, search.apply_locations, search.region, search.time_zone], [null, null, null, null]);
});

test("projects at one company are one job with its roles, most recent first", () => {
  const { profile } = read(FIXTURE);
  assert.deepEqual(profile.jobs?.map((entry) => entry.id), ["job-acme-invoices", "job-foo-logistics"]);
  const acme = job(profile, "job-acme-invoices");
  assert.deepEqual(
    acme.roles.map(({ title, period }) => [title, period.start, period.end]),
    [
      ["Senior Platform Engineer", "2024", "present"],
      ["Platform Lead", "2022-03", "2024"],
      ["Backend Engineer", "2020", "2022-02"],
    ],
  );
  assert.deepEqual(acme.roles[2]?.duties, [
    "Design of the portal API:\n- Read models.\n- Access rules.",
    "Built the whole API.",
    "Wrote the public guide (https://guide.example.com/start).",
  ]);
  assert.deepEqual(acme.projects.map((entry) => entry.id), ["prj-acme-billing", "prj-acme-portal"]);
  assert.equal(acme.industry, null);
  // "Related: …" closes the text of the project and is not one of its results.
  assert.match(acme.projects[1]?.context ?? "", /\n\nRelated: \[Billing platform/);
  assert.equal(achievementsOf(profile, "prj-acme-portal").length, 2);
  // With several roles the source does not say whose the duties are: they stay in the context.
  assert.equal(acme.roles[0]?.duties, null);
  assert.match(acme.projects[0]?.context ?? "", /^Team: 6 engineers\n\n[\s\S]*## What I did\n\n- Split the engine/);
  // A heading and a "---" inside a code block do not split the text.
  assert.match(acme.projects[0]?.context ?? "", /# rebuild the read model\n\n---\n\n# then check it/);
});

test("projects outside jobs are recognised by the company", () => {
  const projects = read(FIXTURE).profile.projects ?? [];
  assert.deepEqual(
    projects.map(({ id, kind, link, result }) => [id, kind, link, result]),
    [
      ["prj-tide-clock", "own", "https://tide-clock.example/", "Built a tide clock used by 400 sailors a month."],
      ["prj-logview", "own", "https://github.com/mira-example/logview", "A terminal log viewer with 900 stars."],
      ["prj-route-planner", "study", null, "Planned bus routes for one district."],
    ],
  );
  assert.deepEqual(projects[0]?.period, { start: "2023", end: "2023" });
  assert.match(projects[0]?.context ?? "", /## Features in detail\n\n### Alerts\n\n- A message[\s\S]*## What I did\n\n- Drew/);
});

test("results and what went well are achievements of the project", () => {
  const { profile } = read(FIXTURE);
  const billing = achievementsOf(profile, "prj-acme-billing");
  assert.deepEqual(billing.map((entry) => entry.result), [
    "Rebuilt billing; reports 40s → 3s.",
    "Moved billing without downtime",
    "The engine went live on the planned day.",
    "Reports went from 40s to 3s.",
    "Hosting went down by a third.\n- Most of it came from partitioning.",
  ]);
  assert.equal(
    billing[1]?.how,
    "I ran both engines side by side:\n1. Shadow run: compared every invoice with diff --strict.\n2. Switched shops in groups of 50.",
  );
  assert.equal(billing[2]?.origin.quote, "## What I did well — Core\n### Results\nThe engine went live on the planned day.");
  assert.match(billing[4]?.origin.quote ?? "", /^## Results\n\*\*Costs:\*\*\n- Hosting/);
  assert.ok((profile.achievements ?? []).every((entry) => entry.number === null && entry.ai_involved === null));
  // "Solo project" is the only place where the source says whose the result is.
  assert.equal(billing[0]?.contribution, null);
  assert.deepEqual(achievementsOf(profile, "prj-tide-clock").map((entry) => entry.contribution), ["own"]);
});

test("skills link to their projects and quote the explanations", () => {
  const skills = read(FIXTURE).profile.skills ?? [];
  assert.deepEqual(
    skills.map(({ id, evidence }) => [id, evidence]),
    [
      ["skill-postgresql", ["prj-acme-billing", "prj-acme-portal", "prj-tide-clock"]],
      ["skill-c-plus-plus", ["prj-route-planner", "prj-logview"]],
      ["skill-c-sharp", ["prj-foo-sync"]],
      ["skill-mentoring", ["prj-acme-billing"]],
      ["skill-api-design", ["prj-acme-portal"]],
    ],
  );
  assert.match(skills[0]?.origin.quote ?? "", /^### Languages and tools\n- \*\*PostgreSQL\*\* \(aka Postgres, PG\)/);
  assert.match(skills[0]?.origin.quote ?? "", /\n- \*\*PostgreSQL\*\*: Stored the tide tables\.$/);
});

test("the coverage report lists every block and the text with no place in the profile", () => {
  const { coverage } = read(FIXTURE);
  assert.deepEqual(
    coverage.blocks.map(({ block, status, extracted_by }) => [block, status, extracted_by]),
    [
      ["P-01", "found", "rule"],
      ["P-02", "partial", "rule"],
      ["P-03", "partial", "rule"],
      ["P-04", "found", "rule"],
      ["P-05", "partial", "rule"],
      ["P-06", "partial", "rule"],
      ["P-07", "found", "rule"],
      ["P-08", "missing", null],
      ["P-09", "missing", null],
      ["P-10", "missing", null],
      ["P-11", "missing", null],
    ],
  );
  assert.deepEqual(coverage.unmapped.map((entry) => entry.place).sort(), ["FAQ", "Header", "Summary"]);
  assert.deepEqual(coverage.warnings, []);
  assert.equal(coverage.source.source_updated, "2026-05-04");
  assert.equal(coverage.source.estimated_tokens, Math.ceil(FIXTURE.length / 4));
});

test("nothing is lost and every quote is verbatim", () => {
  const { profile, coverage } = read(FIXTURE);
  const texts: string[] = coverage.unmapped.map((entry) => entry.text);
  const quotes: string[] = [];
  const walk = (value: unknown, key: string): void => {
    if (typeof value === "string") (key === "quote" ? quotes : texts).push(value);
    else if (value !== null && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(profile, "");

  const lines = new Set(FIXTURE.split("\n"));
  for (const line of quotes.join("\n").split("\n")) assert.ok(line === "" || lines.has(line), `not in the source: ${line}`);

  // The words of a line without marks, so that Markdown and plain text compare equal.
  const words = (text: string): string => plainText(text).replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "").replace(/\s+/g, " ").trim();
  const kept = words([...texts, ...quotes].map(plainText).join("\n"));
  const service = /^(#|---|```|\[Full CV index|- Candidate:|Last updated:|This is the CV of|- \[.*\]\(\S*\/projects\/\S*\) \()/;
  const lost = FIXTURE.split("\n").filter((line) => {
    // A "Stack & skills" line repeats the explanation of the index.
    const text = words(line.replace(/^- \*\*[^*]+\*\*: /, ""));
    return text !== "" && !service.test(line) && !kept.includes(text);
  });
  assert.deepEqual(lost, []);
});

test("the same source gives the same result", () => {
  assert.deepEqual(read(FIXTURE), read(FIXTURE));
  assert.deepEqual(read(`\uFEFF${FIXTURE.replaceAll("\n", "\r\n")}`), read(FIXTURE));
});

test("a job without a readable period or role is reported, not guessed", () => {
  for (const [part, replacement, absent] of [
    ["- Period: 2018-01 — 2019-12", "- Period: about two years", "period"],
    ["- Period: 2018-01 — 2019-12", "- Period: 2019-12 — 2018-01", "period"],
    ["- Period: 2018-01 — 2019-12\n- Role: Backend Engineer\n", "- Period: 2018-01 — 2019-12\n", "role"],
  ] as const) {
    const result = broken(part, replacement);
    assert.deepEqual(result.profile.jobs?.map((entry) => entry.id), ["job-acme-invoices"]);
    const left = result.coverage.unmapped.find((entry) => entry.block === "P-06");
    assert.match(left?.reason ?? "", new RegExp(`: ${absent}$`));
    assert.match(left?.text ?? "", /Rewrote the sync service/);
    assert.equal(result.profile.skills?.find((skill) => skill.id === "skill-c-sharp")?.evidence, null);
    assert.equal(statusOf(result, "P-04"), "partial");
    assert.ok(result.coverage.warnings.some((warning) => warning.startsWith("Warehouse sync")));
  }
});

test("a project outside jobs is kept without its unreadable period", () => {
  const result = broken("- Period: 2023\n", "- Period: last year\n");
  assert.equal(result.profile.projects?.[0]?.period, null);
  assert.equal(statusOf(result, "P-07"), "partial");
  assert.ok(result.coverage.unmapped.some((entry) => entry.text === "last year"));
});

test("a missing company line is read from the heading", () => {
  const result = broken("- Company: Foo Logistics (under NDA)\n", "");
  const foo = job(result.profile, "job-foo-logistics");
  assert.equal(foo.company, "Foo Logistics (under NDA)");
  assert.match(foo.origin.quote ?? "", /^# Warehouse sync @ Foo Logistics/);
});

test("the index and the project sections may disagree", () => {
  const entry = FIXTURE.split("\n").find((line) => line.startsWith("- [Log viewer @")) ?? "";
  const unlisted = broken(`${entry}\n`, "");
  assert.ok(unlisted.coverage.warnings.some((warning) => /^Log viewer .*not in the "Projects" list/.test(warning)));
  assert.ok(unlisted.profile.projects?.some((project) => project.id === "prj-log-viewer"));

  const noSection = read(FIXTURE.slice(0, FIXTURE.lastIndexOf("\n---\n")));
  assert.equal(noSection.coverage.unmapped.find((left) => left.block === "P-06")?.reason, "the project has no section of its own");
  assert.ok(noSection.coverage.warnings.some((warning) => /C\+\+: the evidence points to "route-planner"/.test(warning)));
});

test("header parts and sections outside the format are reported", () => {
  const header = broken("· Remote or hybrid ·", "· Not remote · [Site](https://mira.example) ·");
  assert.equal(header.profile.search.work_formats, null);
  assert.deepEqual(
    header.coverage.unmapped.filter((entry) => entry.place === "Header").map((entry) => entry.text).sort(),
    ["Not remote", "Senior Platform Engineer, Data Tools", "[Site](https://mira.example)"],
  );
  const extra = broken("## FAQ\n", "## Spoken languages\n\nFinnish and English.\n\n## FAQ\n");
  assert.equal(extra.profile.languages, null);
  assert.ok(extra.coverage.unmapped.some((entry) => entry.text === "## Spoken languages\n\nFinnish and English."));

  const skill = broken("- **Mentoring** — 3 yrs", "- Mentoring — 3 yrs");
  assert.equal(statusOf(skill, "P-04"), "partial");
  // The project section still has the skill.
  assert.ok(skill.profile.skills?.some((entry) => entry.id === "skill-mentoring"));

  const noContacts = broken(FIXTURE.split("\n")[2] ?? "", "");
  assert.equal(statusOf(noContacts, "P-03"), "missing");
  assert.equal(noContacts.profile.contacts.origin, null);
});

test("a text that is not an index CV is rejected", () => {
  for (const [text, message] of [
    ["", /does not start with/],
    ["Mira Example, engineer", /does not start with/],
    ["<!doctype html><html></html>", /HTML page/],
    [FIXTURE.slice(0, FIXTURE.indexOf("\n---\n")), /no project sections/],
    ["# Notes\n\n---\n\n# More notes\n\nText", /no project sections/],
  ] as const) {
    assert.throws(
      () => read(text),
      (error) => error instanceof IndexCvFormatError && message.test(error.message),
    );
  }
});

test("periods and roles", () => {
  assert.deepEqual(parsePeriod("2022-03 — present"), { start: "2022-03", end: "present" });
  assert.deepEqual(parsePeriod("2022"), { start: "2022", end: "2022" });
  for (const text of ["2022-13", "2022 — soon", "present", "2022 — 2021", ""]) assert.equal(parsePeriod(text), null, text);
  const period = { start: "2020", end: "2022" };
  // Not every part has dates: the line stays one title.
  assert.deepEqual(parseRoles("Developer, then Lead (2021 — 2022)", period), [
    { title: "Developer, then Lead (2021 — 2022)", period },
  ]);
  assert.deepEqual(mergePeriods(period, { start: "2021-05", end: "present" }), { start: "2020", end: "present" });
  assert.equal(mergePeriods(period, { start: "2023", end: "2024" }), null);
});

test("Markdown to plain text", () => {
  assert.equal(plainText("**Bold** and *it* with `a *b* c`, 2 * 3 * 4"), "Bold and it with a *b* c, 2 * 3 * 4");
  assert.equal(plainText("[**Docs**](https://example.com/a_(b)) [a@b.fi](mailto:a@b.fi)"), "Docs (https://example.com/a_(b)) a@b.fi");
  assert.equal(itemText("1. One\n   - Two"), "One\n- Two");
  assert.deepEqual(
    parseBlocks(["Intro:", "- a", "", "  more", "", "- b", "", "```", "- c", "```", "End"]).map((block) => block.raw),
    ["Intro:", "- a\n\n  more", "- b", "```\n- c\n```\nEnd"],
  );
  assert.deepEqual([slugify("Über C# & C++"), slugify("#1 of 100+"), slugify("日本")], ["uber-c-sharp-c-plus-plus", "1-of-100", "item"]);
});
