// Contracts of the writer's files, checked on the example data in `contract/examples/data/`.
// Cases:
// - every example file is valid together with the files it refers to, and every schema property has a description;
// - the profile of the example data is the profile example;
// - each validator lists every violation, schema first, then references;
// - quotes: whitespace may differ, words may not;
// - drafts reject what only code or the candidate may write;
// - profile units have ids or paths;
// - the consumer check of vacancy.json accepts what the reader's schema accepts and a newer minor version.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  EXAMPLE_ROOT,
  GROUP,
  KESTREL,
  NIMBUS,
  ORBIT,
  PAPERLANE,
  analysisDraft,
  vacancy,
  violationsOf,
} from "../../storage/testing.ts";
import { cvFileHash } from "../../storage/index.ts";
import type { Loose } from "../../storage/testing.ts";
import {
  WRITER_SCHEMAS,
  hasQuote,
  hasTerm,
  mergedPriority,
  profileUnits,
  requirementsDraft,
  validateAnalysis,
  validateConfirmation,
  validateCv,
  validateDraft,
  validateGroup,
  validateMatch,
  validateProfile,
  validateReport,
  validateRequirements,
  validateVacancy,
} from "../index.ts";

function load(path: string): Loose {
  return JSON.parse(readFileSync(`${EXAMPLE_ROOT}/${path}`, "utf8")) as Loose;
}
const group = (file: string): Loose => load(`groups/${GROUP}/${file}.json`);
const analysis = (id: string): Loose => load(`vacancies/${id}/analysis.json`);
const profile = validateProfile(load("profile/profile.json"));
const related = { requirements: validateRequirements(group("requirements")), profile };

test("the example files are valid with everything they refer to", () => {
  for (const id of [NIMBUS, PAPERLANE, ORBIT, KESTREL]) {
    validateAnalysis(analysis(id), { vacancy: validateVacancy(load(`vacancies/${id}/vacancy.json`)) });
  }
  validateGroup(group("group"));
  validateRequirements(group("requirements"), { analyses: [NIMBUS, PAPERLANE, ORBIT].map(analysis) });
  validateMatch(group("match"), related);
  validateConfirmation(group("confirmation"));
  validateCv(group("cv"), related);
  const report = validateReport(group("report"));
  assert.equal(report.cv_sha256, cvFileHash(EXAMPLE_ROOT, GROUP));
});

test("the example data uses the profile example", () => {
  const example = readFileSync(new URL("../../../contract/examples/profile.example.json", import.meta.url), "utf8");
  assert.deepEqual(profile, JSON.parse(example));
});

test("every schema property has a description", () => {
  const missing: string[] = [];
  const walk = (node: unknown, at: string): void => {
    if (node === null || typeof node !== "object") return;
    const { properties } = node as { properties?: Record<string, { description?: string }> };
    if (properties && !/\/(if|then|else)$/.test(at)) {
      for (const [key, property] of Object.entries(properties)) if (!property.description) missing.push(`${at}/${key}`);
    }
    for (const [key, child] of Object.entries(node)) walk(child, `${at}/${key}`);
  };
  for (const [name, schema] of Object.entries(WRITER_SCHEMAS)) walk(schema, name);
  assert.deepEqual(missing, []);
});

test("schema violations are all listed", () => {
  const cv = group("cv");
  delete cv.header.name;
  cv.photo = "me.png";
  cv.summary[0].units = [];
  cv.experience[0].bullets[0].units = ["src-cv-2026"];
  const violations = violationsOf(() => validateCv(cv, related));
  assert.equal(violations.length, 4, violations.join("\n"));
  assert.ok(violations.includes('/header: missing key "name"'));
  assert.ok(violations.includes('/: unknown key "photo"'));
});

test("quotes match with other whitespace, never with other words", () => {
  assert.ok(hasQuote("moving from\n  server-rendered\u00a0pages", "moving from server-rendered pages"));
  assert.ok(!hasQuote("TypeScript in production", "typescript in production"));
  assert.ok(!hasQuote("TypeScript", " "));
  assert.ok(hasTerm("We use C++ and Go.", "c++") && hasTerm("We use C++ and Go.", "go"));
  assert.ok(!hasTerm("A good team", "Go"));
});

test("an analysis with invented quotes and broken references lists all of them", () => {
  const broken = analysis(NIMBUS);
  broken.requirements[0].quote = "Ten years of TypeScript";
  // In the title only: a requirement must be quoted from the description.
  broken.requirements[1].quote = "Senior Frontend Engineer";
  broken.requirements[2].id = "req-typescript";
  broken.keywords[0].term = "Rust";
  broken.keywords[1].requirements = ["req-missing"];
  broken.areas_of_work[0].based_on = ["resp-missing"];
  broken.problems[0].origin = { kind: "vacancy", quote: "Not there", date: null };
  const text = violationsOf(() => validateAnalysis(broken, { vacancy: load(`vacancies/${NIMBUS}/vacancy.json`) })).join("\n");
  for (const at of [
    "/requirements/0/quote: the quote",
    "/requirements/1/quote: the quote",
    '/requirements/2/id: duplicate "req-typescript"',
    '/keywords/0/term: the vacancy does not have "Rust"',
    '/keywords/1/requirements/0: unknown requirement "req-missing"',
    "/areas_of_work/0/based_on/0: unknown",
    "/problems/0/origin/kind: a problem is a proposal",
    "/problems/0/origin/quote: the quote",
  ]) {
    assert.ok(text.includes(at), `${at} is not in\n${text}`);
  }
});

test("an unmarked requirement is must-have", () => {
  const broken = analysis(PAPERLANE);
  broken.requirements[0].priority = "nice_to_have";
  assert.deepEqual(violationsOf(() => validateAnalysis(broken)), ['/requirements/0/priority: must be "must_have"']);
});

test("a merged requirement is must-have at half of the vacancies that name it", () => {
  assert.equal(mergedPriority(2, 1), "must_have");
  assert.equal(mergedPriority(3, 1), "nice_to_have");
  assert.equal(mergedPriority(1, 0), "nice_to_have");
});

test("counts and unions that do not follow from the analyses are rejected", () => {
  const analyses = [NIMBUS, PAPERLANE, ORBIT].map(analysis);
  const broken = group("requirements");
  broken.requirements[2].must_have_count = 2;
  broken.ai_role = true;
  const violations = violationsOf(() => validateRequirements(broken, { analyses }));
  assert.deepEqual(violations, [
    "/requirements: is not what the analyses of the group give",
    "/ai_role: is not what the analyses of the group give",
  ]);
  broken.requirements[0].vacancy_count = 7;
  assert.match(violationsOf(() => validateRequirements(broken)).join(), /vacancy_count: is 7, its members give 3/);
});

test("a match must cover every merged requirement once, with units of the profile", () => {
  const broken = group("match");
  broken.matches[0].units = ["skill-rust", "languages/9"];
  broken.matches[1].requirement_id = "mreq-missing";
  broken.matches[3].requirement_id = "mreq-typescript";
  assert.deepEqual(violationsOf(() => validateMatch(broken, related)), [
    '/matches/3/requirement_id: duplicate "mreq-typescript"',
    '/matches/0/units/0: unknown profile unit "skill-rust"',
    '/matches/0/units/1: unknown profile unit "languages/9"',
    '/matches/1/requirement_id: unknown merged requirement "mreq-missing"',
    '/matches: "mreq-english" has no match',
    '/matches: "mreq-browser-tests" has no match',
  ]);
  const gap = group("match");
  gap.matches[6].units = ["skill-graphql"];
  gap.matches[0].units = null;
  assert.equal(violationsOf(() => validateMatch(gap)).length, 2);
});

test("a CV with unknown units, another job's achievement and changed facts lists all of them", () => {
  const cv = group("cv");
  cv.header.name = "Alexandra Example";
  cv.header.contacts.github = "https://github.com/alex-example";
  cv.summary[2].units = ["ach-missing"];
  cv.skills[0].requirements = ["mreq-missing"];
  cv.experience[0].positions[0].period.start = "2020-04";
  cv.experience[2].company = "Sample Laboratories";
  cv.experience[2].intro.units = ["ach-checkout-conversion"];
  cv.projects[0].link = "https://example.com/other";
  cv.education[0].year = "2017";
  const violations = violationsOf(() => validateCv(cv, related));
  assert.equal(violations.length, 10, violations.join("\n"));
  assert.ok(violations.includes('/summary/2/units/0: unknown profile unit "ach-missing"'));
  assert.ok(
    violations.includes('/experience/2/intro/units/0: "ach-checkout-conversion" belongs to "job-example-corp", not to "job-sample-labs"'),
  );
});

test("a CV with an unknown job, project and education unit is rejected", () => {
  const cv = group("cv");
  cv.experience[0].job_id = "job-missing";
  cv.projects[0].project_id = "prj-checkout";
  cv.education[0].unit = "education/certifications/0";
  const text = violationsOf(() => validateCv(cv, related)).join("\n");
  assert.match(text, /\/experience\/0\/job_id: unknown job "job-missing"/);
  assert.match(text, /\/projects\/0\/project_id: unknown project outside jobs "prj-checkout"/);
  assert.match(text, /\/education\/0\/unit: unknown profile unit/);
});

test("a draft cannot hold what code or the candidate writes", () => {
  const merge: Loose = requirementsDraft(related.requirements);
  validateDraft("requirements", merge);
  merge.requirements[0].vacancy_count = 3;
  merge.vacancy_count = 3;
  assert.deepEqual(violationsOf(() => validateDraft("requirements", merge)), [
    '/: unknown key "vacancy_count"',
    '/requirements/0: unknown key "vacancy_count"',
  ]);

  const reading: Loose = structuredClone(analysisDraft(analysis(NIMBUS)));
  validateDraft("analysis", reading);
  reading.review = null;
  reading.requirements[0].priority_source = "candidate";
  reading.industry.origin = { kind: "agent_confirmed", quote: null, date: "2026-10-23" };
  assert.equal(violationsOf(() => validateDraft("analysis", reading)).length, 3);
  assert.throws(() => validateDraft("cv", group("cv")), /unknown key "inputs"/);
});

test("profile units have an id or a path", () => {
  const units = new Map(profileUnits(profile).map((unit) => [unit.ref, unit]));
  for (const ref of ["person", "search", "contacts", "languages/1", "education/qualifications/0", "hobbies/0", "note-2020-break"]) {
    assert.ok(units.has(ref), ref);
  }
  assert.ok(!units.has("education/certifications/0") && !units.has("src-cv-2026") && !units.has("dec-graphql-unbacked"));
  assert.equal(units.get("ach-checkout-conversion")?.owner, "job-example-corp");
  assert.equal(units.get("ach-pixel-diff-release")?.owner, "prj-pixel-diff");
});

test("a text of a job needs a unit of that job, and a skill proven elsewhere does not back it", () => {
  const cv = group("cv");
  // Playwright was used in the project outside jobs only.
  cv.experience[0].bullets[0].units = ["skill-playwright", "prj-checkout"];
  cv.experience[0].bullets[1].units = ["skill-graphql", "person"];
  cv.projects[0].bullets[0].units = ["skill-typescript"];
  assert.deepEqual(violationsOf(() => validateCv(cv, related)), [
    '/experience/0/bullets/0/units/0: the evidence of "skill-playwright" is not in "job-example-corp"',
    '/experience/0/bullets/1/units: names nothing of "job-example-corp": the job, a project or an achievement',
    '/projects/0/bullets/0/units: names nothing of "prj-pixel-diff": the job, a project or an achievement',
  ]);
  // GraphQL has no evidence: on the candidate's word it stays in the skills section (GEN-10).
  assert.ok(group("cv").skills.some((line: Loose) => line.units.includes("skill-graphql")));
});

test("the period of a single line is that of the units it names", () => {
  const cv = group("cv");
  const line = cv.experience[1];
  line.period = { start: "2020-09", end: "2020-07" };
  assert.deepEqual(violationsOf(() => validateCv(cv)), ["/experience/1/period: ends before it starts"]);
  line.period = { start: "2019-07", end: "2020-09" };
  assert.deepEqual(violationsOf(() => validateCv(cv, related)), ["/experience/1/period: the units of the line give 2020-07 to 2020-09"]);
  line.units = ["person"];
  assert.match(violationsOf(() => validateCv(cv, related)).join(), /names no job, project or note with dates/);
  // Two older jobs in one line: from the first start to the last end.
  line.units = ["job-sample-labs", "job-example-corp"];
  line.period = { start: "2018", end: "present" };
  validateCv(cv, related);
});

test("a line can show an earlier role of a job, and the dates of a named job win over its projects", () => {
  const cv = group("cv");
  const line = cv.experience[1];
  line.units = ["job-example-corp"];
  line.period = { start: "2021-02", end: "2023-03" };
  validateCv(cv, related);
  line.period = { start: "2021-02", end: "2022" };
  assert.deepEqual(violationsOf(() => validateCv(cv, related)), [
    "/experience/1/period: the units of the line give 2021-02 to present, or the dates of its roles: 2023-04 to present, 2021-02 to 2023-03",
  ]);
  const profile = structuredClone(related.profile);
  const project = profile.jobs?.[0]?.projects[0] ?? assert.fail();
  project.period = { start: "2021", end: "2023" };
  line.units = ["job-example-corp", project.id];
  line.period = { start: "2021-02", end: "present" };
  validateCv(cv, { ...related, profile });
});

test("a producer is strict, a consumer accepts any 1.x and unknown keys", () => {
  const cv = group("cv");
  cv.schema_version = "1.3";
  cv.header.pronouns = "they";
  assert.equal(violationsOf(() => validateCv(cv)).length, 2);
  assert.equal(validateCv.consumer(cv), cv);
  cv.schema_version = "2.0";
  delete cv.header.name;
  assert.equal(violationsOf(() => validateCv.consumer(cv)).length, 2);
});

test("keywords ignore Markdown marks, escapes and Unicode forms; quotes do not", () => {
  assert.ok(hasTerm("We use **Type**Script, C\\# and Node\\.js", "TypeScript"));
  assert.ok(hasTerm("We use C\\# and Node\\.js", "C#") && hasTerm("We use C\\# and Node\\.js", "Node.js"));
  assert.ok(hasTerm("Know [React Query](https://example.com/x)", "React Query"));
  assert.ok(!hasTerm("Know [React](https://example.com/vue)", "Vue"));
  assert.ok(hasTerm("Re\u0301sume\u0301 parsing", "r\u00e9sum\u00e9"));
  assert.ok(!hasTerm("anything", "**"));
  assert.ok(!hasQuote("Strong **TypeScript**", "Strong TypeScript"));
});

test("the consumer check of vacancy.json follows the reader's schema", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../../../../vacancy-reader/contract/vacancy.schema.json", import.meta.url), "utf8"),
  ) as { required: string[]; properties: { schema_version: { enum: string[] }; extracted_by: { enum: string[] } } };
  for (const extracted_by of schema.properties.extracted_by.enum) {
    const newest = { ...vacancy(), schema_version: schema.properties.schema_version.enum.at(-1), extracted_by };
    assert.equal(validateVacancy(newest), newest);
  }
  assert.deepEqual(violationsOf(() => validateVacancy({ ...vacancy(), schema_version: "1.0", extracted_by: "api" })), [
    '/extracted_by: "api" needs schema_version 1.1 or later, this is 1.0',
  ]);
  assert.throws(() => validateVacancy({ ...vacancy(), extracted_by: "manual" }), /extracted_by: must be one of \["rule","llm","api"\]/);
  for (const key of schema.required) {
    const broken: Loose = vacancy();
    delete broken[key];
    assert.deepEqual(violationsOf(() => validateVacancy(broken)), [`/: missing key "${key}"`]);
  }
  validateVacancy({ ...vacancy(), schema_version: "1.4", seniority: "Senior" });
  assert.throws(() => validateVacancy({ ...vacancy(), schema_version: "2.0" }), /schema_version/);
  assert.throws(() => validateVacancy({ ...vacancy(), source_url: "javascript:alert(1)" }), /source_url/);
});
