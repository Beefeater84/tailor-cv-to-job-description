// Contracts of the vacancy search: schemas, the rules a schema cannot say and the id of a found vacancy.
// Cases:
// - the committed examples are valid, come back as the same object and have the current version;
// - every property in the schemas has a description;
// - only a title and a limit are required to search; the other filters may be null;
// - a missing key, an unknown key, an empty list, a blank text, a repeated value and a wrong version, code or date are rejected;
// - a time that Date.parse cannot read is rejected in every contract; an id that Windows reserves is rejected;
// - a range with the minimum above the maximum, or with no end, is rejected, also inside a run and a group source;
// - a found vacancy: a posting that occurs twice, a last seen time before the first, a text from a posting it does not
//   have and a posting URL without a usable host are rejected;
// - a run: the state must agree with the times, the counts, the cost, the error and the id of the run at the
//   source; every set filter is in one list; the counts must fit; a cost above the maximum is kept;
// - a group search: `taken` needs a vacancy id and other marks have none; examples only for a source by examples; no repeated ids;
// - a candidate summary names each skill and language once; an assessment has quotes, references, hashes and known answers;
// - a proposal has a reason for each set filter and for no other, and names only its own examples;
// - the id is stable, safe as a folder name, ignores case and spaces, and tells different names and openings apart.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ContractError,
  SEARCH_SCHEMAS,
  SEARCH_VERSION,
  foundVacancyId,
  validateAssessment,
  validateCandidate,
  validateFilters,
  validateFoundMark,
  validateFoundVacancy,
  validateGroupSearch,
  validateProposal,
  validateRun,
} from "./index.ts";

// An example as a loosely typed object, so tests can break it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Validate = (value: unknown) => unknown;

function example(name: string): Loose {
  return JSON.parse(readFileSync(new URL(`../../contract/examples/${name}.example.json`, import.meta.url), "utf8"));
}

/** The violations of an example after `change`. */
function violations(validate: Validate, name: string, change: (value: Loose) => void): string[] {
  const value = example(name);
  change(value);
  try {
    validate(value);
  } catch (error) {
    assert.ok(error instanceof ContractError);
    return error.violations;
  }
  return [];
}

const filters = (change: (value: Loose) => void): string[] => violations(validateFilters, "filters", change);
const found = (change: (value: Loose) => void): string[] => violations(validateFoundVacancy, "found-vacancy", change);
const run = (change: (value: Loose) => void): string[] => violations(validateRun, "run", change);
const group = (change: (value: Loose) => void): string[] => violations(validateGroupSearch, "group-search", change);

test("the examples are valid", () => {
  const examples: [string, Validate][] = [
    ["filters", validateFilters],
    ["found-vacancy", validateFoundVacancy],
    ["run", validateRun],
    ["group-search", validateGroupSearch],
    ["candidate", validateCandidate],
    ["assessment", validateAssessment],
    ["proposal", validateProposal],
  ];
  for (const [name, validate] of examples) {
    const value = example(name);
    assert.equal(validate(value), value);
    assert.equal(value.schema_version, SEARCH_VERSION);
  }
});

test("every schema property has a description", () => {
  const missing: string[] = [];
  const walk = (node: unknown, at: string): void => {
    if (node === null || typeof node !== "object") return;
    const { properties } = node as { properties?: Record<string, { description?: string }> };
    for (const [key, property] of Object.entries(properties ?? {})) {
      if (!property.description) missing.push(`${at}/properties/${key}`);
    }
    for (const [key, child] of Object.entries(node)) walk(child, `${at}/${key}`);
  };
  walk(SEARCH_SCHEMAS, "");
  assert.deepEqual(missing, []);
});

test("only a title and a limit are required to search", () => {
  const unset = (value: Loose): void => {
    for (const key of Object.keys(value)) if (!["schema_version", "titles_include", "limit"].includes(key)) value[key] = null;
  };
  assert.deepEqual(filters(unset), []);
  assert.deepEqual(filters((f) => (f.titles_include = null)), ["/titles_include: must be array"]);
  assert.deepEqual(filters((f) => (f.limit = null)), ["/limit: must be integer"]);
  assert.deepEqual(filters((f) => (f.limit = 0)), ["/limit: must be >= 1"]);
  assert.deepEqual(filters((f) => (f.exclude_agencies = false)), ["/exclude_agencies: must be one of [true,null]"]);
});

test("the shape of a value is checked, and every violation is listed", () => {
  assert.deepEqual(
    filters((f) => {
      delete f.languages;
      f.salary = 1;
      f.schema_version = "2.0";
      f.titles_include = [];
      f.titles_exclude = ["Intern", "Intern"];
      f.countries = ["Portugal"];
      f.companies_exclude = [" "];
    }).sort(),
    [
      '/: missing key "languages"',
      '/: unknown key "salary"',
      '/companies_exclude/0: must match pattern "\\S"',
      '/countries/0: must match pattern "^[A-Z]{2}$"',
      '/schema_version: must be "1.0"',
      "/titles_exclude: must NOT have duplicate items (items ## 0 and 1 are identical)",
      "/titles_include: must NOT have fewer than 1 items",
    ],
  );
  assert.deepEqual(found((v) => (v.company.recruiter = "A. Person")), ['/company: unknown key "recruiter"']);
  assert.deepEqual(found((v) => (v.postings = [])), ["/postings: must NOT have fewer than 1 items"]);
  assert.deepEqual(found((v) => (v.postings[0].url = "javascript:alert(1)")), ['/postings/0/url: must match pattern "^https?://"']);
  assert.deepEqual(found((v) => (v.postings[0].published_on = "2026-13-01")), ['/postings/0/published_on: must match format "date"']);
  assert.deepEqual(run((r) => (r.filters.countries = [])), ["/filters/countries: must NOT have fewer than 1 items"]);
});

test("a time that cannot be read is rejected", () => {
  for (const time of ["2026-12-20T09:00:00+02", "2026-06-30T23:59:60Z"]) {
    const message = 'must match format "date-time"';
    assert.deepEqual(found((v) => (v.last_seen_at = time)), [`/last_seen_at: ${message}`]);
    assert.deepEqual(found((v) => (v.first_seen_at = time)), [`/first_seen_at: ${message}`]);
    for (const key of ["created_at", "started_at", "finished_at"]) assert.deepEqual(run((r) => (r[key] = time)), [`/${key}: ${message}`]);
  }
  assert.deepEqual(found((v) => (v.last_seen_at = "2026-12-20T09:00:00.5+02:00")), []);
});

test("an id that Windows reserves for a device is rejected", () => {
  for (const id of ["con", "prn", "aux", "nul", "com1", "lpt9"]) {
    assert.match(found((v) => (v.id = id)).join(), /^\/id: must match pattern/);
    assert.match(run((r) => (r.id = id)).join(), /^\/id: must match pattern/);
    assert.match(group((g) => (g.group_id = id)).join(), /^\/group_id: must match pattern/);
    assert.match(group((g) => (g.found[0].vacancy_id = id)).join(), /^\/found\/0\/vacancy_id: must match pattern/);
  }
  assert.deepEqual(group((g) => (g.group_id = "con-2")), []);
});

test("a range with the minimum above the maximum or with no end is rejected", () => {
  assert.deepEqual(
    filters((f) => {
      f.company_size = { min: 500, max: 10 };
      f.years_of_experience = { min: null, max: null };
    }),
    [
      "/company_size: the minimum 500 is above the maximum 10",
      "/years_of_experience: has no minimum and no maximum, use null instead of the range",
    ],
  );
  assert.deepEqual(filters((f) => (f.company_size = { min: 10, max: 10 })), []);
  assert.deepEqual(
    found((v) => {
      v.company.size.min = 300;
      v.salary.min = 70000.5;
    }),
    ["/company/size: the minimum 300 is above the maximum 200", "/salary: the minimum 70000.5 is above the maximum 62000"],
  );
  const nested = { min: 2, max: 1 };
  assert.deepEqual(run((r) => (r.filters.company_size = nested)), ["/filters/company_size: the minimum 2 is above the maximum 1"]);
  assert.deepEqual(group((g) => (g.sources[1].filters.company_size = nested)), [
    "/sources/1/filters/company_size: the minimum 2 is above the maximum 1",
  ]);
});

test("a found vacancy has each posting once and was not last seen before the first time", () => {
  assert.deepEqual(found((v) => v.postings.push({ ...v.postings[0], url: "https://jobs.example/other" })), ['/postings/2: duplicate "greenhouse: 7000001"']);
  assert.deepEqual(found((v) => (v.postings[1].source_id = v.postings[0].source_id)), [], "another source may use the same id");
  assert.deepEqual(found((v) => (v.description_posting.source = "linkedin")), ['/description_posting: the vacancy has no posting "linkedin: 7000001"']);
  // 10:00 at +02:00 is 08:00 UTC: earlier than 09:00 UTC, though it sorts later as text.
  assert.deepEqual(found((v) => (v.last_seen_at = "2026-12-10T10:00:00+02:00")), ["/last_seen_at: is before first_seen_at"]);
});

test("the URL of a posting has a usable host", () => {
  for (const url of ["https://jobs.example:99999/x", "https://1.2.3.999/x", "https://", "https://www./x", "https://./x"]) {
    assert.deepEqual(found((v) => (v.postings[1].url = url)), [`/postings/1/url: is not the address of a site: "${url}"`]);
  }
});

test("the state of a run agrees with its times, counts, cost and error", () => {
  const nothing = { source_run_id: null, started_at: null, finished_at: null, counts: null, cost_usd: null, error: null };
  assert.deepEqual(run((r) => Object.assign(r, nothing, { state: "queued" })), []);
  assert.deepEqual(run((r) => Object.assign(r, { state: "running", finished_at: null, counts: null, cost_usd: null })), []);
  assert.deepEqual(run((r) => Object.assign(r, { state: "failed", cost_usd: null, error: "The source did not answer." })), []);
  assert.deepEqual(run((r) => Object.assign(r, nothing, { state: "failed", finished_at: r.created_at, error: "No key." })), []);

  const must = (state: string, field: string, not = ""): string => `/${field}: must ${not}be null when the state is "${state}"`;
  assert.deepEqual(run((r) => Object.assign(r, { state: "queued", error: "x" })), ["source_run_id", "started_at", "finished_at", "counts", "cost_usd", "error"].map((f) => must("queued", f)));
  assert.deepEqual(run((r) => Object.assign(r, { state: "running", started_at: null, error: "x" })), [
    must("running", "started_at", "not "),
    must("running", "finished_at"),
    must("running", "error"),
  ]);
  assert.deepEqual(run((r) => Object.assign(r, nothing, { error: "x" })), [
    ...["started_at", "finished_at", "counts", "cost_usd"].map((f) => must("succeeded", f, "not ")),
    must("succeeded", "error"),
  ]);
  assert.deepEqual(run((r) => Object.assign(r, { state: "failed", finished_at: null })), [must("failed", "finished_at", "not "), must("failed", "error", "not ")]);
  assert.deepEqual(run((r) => Object.assign(r, { state: "failed", started_at: null, error: "x" })), [
    "/source_run_id: must be null when the run did not start",
    "/counts: must be null when the run did not start",
    "/cost_usd: must be null when the run did not start",
  ]);
  assert.deepEqual(run((r) => (r.source_run_id = null)), []);
  assert.deepEqual(run((r) => (r.source_run_id = " ")).length > 0, true);
  assert.deepEqual(run((r) => (r.started_at = "2026-12-20T08:00:00Z")), ["/started_at: is before created_at"]);
  assert.deepEqual(run((r) => (r.finished_at = r.created_at)), ["/finished_at: is before started_at"]);
});

test("a run says once where each set filter is applied", () => {
  assert.deepEqual(
    run((r) => {
      r.filters.languages = null;
      r.filter_use.by_code = ["company_size", "limit", "companies_exclude"];
      r.filter_use.not_applied = null;
    }),
    [
      '/filter_use/by_source/4: the filter "languages" is not set',
      '/filter_use/by_code/1: the filter "limit" is already in another list',
      '/filter_use: does not say where the filter "years_of_experience" is applied',
      '/filter_use: does not say where the filter "posted_within_days" is applied',
    ],
  );
});

test("the counts of a run fit, and a cost above the maximum is kept", () => {
  assert.deepEqual(run((r) => (r.counts.new = 40)), ["/counts: new, known, dropped, over_limit and skipped give 54, more than the 42 received"]);
  assert.deepEqual(run((r) => (r.counts.added = 32)), ["/counts/added: is 32, more than the 31 new and known vacancies"]);
  assert.deepEqual(run((r) => (r.cost_usd = r.max_cost_usd + 0.1)), []);
  assert.deepEqual(run((r) => (r.max_cost_usd = null)), ["/max_cost_usd: must be number"]);
});

test("a taken vacancy has a vacancy id and other marks have none", () => {
  const breakMarks = (g: Loose): void => {
    g.found[0].vacancy_id = null;
    g.found[2].vacancy_id = "some-vacancy";
  };
  assert.deepEqual(group(breakMarks), [
    '/found/0/vacancy_id: must not be null when the mark is "taken"',
    '/found/2/vacancy_id: must be null when the mark is "hidden"',
  ]);
  const mark = example("group-search").found[0];
  assert.equal(validateFoundMark(mark), mark);
  assert.throws(() => validateFoundMark({ ...mark, vacancy_id: null }), /\/vacancy_id: must not be null when the mark is "taken"/);
  assert.throws(() => validateFoundMark({ ...mark, mark: "seen" }), /\/mark: must be one of \["new","hidden","taken"\]/);
});

test("the sources and found vacancies of a group are consistent", () => {
  assert.deepEqual(group((g) => Object.assign(g, { sources: null, found: null })), []);
  assert.deepEqual(
    group((g) => {
      g.sources[0].example_vacancy_ids = g.sources[1].example_vacancy_ids;
      g.sources[1].example_vacancy_ids = null;
      g.sources[1].id = g.sources[0].id;
      g.found[1].found_vacancy_id = g.found[2].found_vacancy_id;
    }),
    [
      '/sources/1/id: duplicate "src-filters"',
      '/sources/0/example_vacancy_ids: must be null when the kind is "filters"',
      '/sources/1/example_vacancy_ids: must not be null when the kind is "examples"',
      '/found/2/found_vacancy_id: duplicate "tidegate-labs-frontend-engineer-b2c3d4e5f6"',
    ],
  );
});

test("the id of a found vacancy is stable and safe as a folder name", () => {
  const { id, company, title } = example("found-vacancy");
  assert.equal(foundVacancyId(company.name, title), id);
  assert.equal(foundVacancyId(` ${company.name.toUpperCase()}`, title.replace(" ", "\u00a0 ")), id);
  assert.notEqual(foundVacancyId("Acorn Data", "Engineer"), foundVacancyId("Acorn", "Data Engineer"));
  assert.notEqual(foundVacancyId("Acorn", "C++ Developer"), foundVacancyId("Acorn", "C# Developer"));
  const second = foundVacancyId(company.name, title, "greenhouse 7000009");
  assert.notEqual(second, id);
  assert.equal(foundVacancyId(company.name, title, "greenhouse 7000009"), second);
  assert.notEqual(foundVacancyId(company.name, title, "greenhouse 7000010"), second);
  for (const [name, role] of [["CON", ""], ["Пример", "Инженер"], ["../..", "a/b\\c"], ["Très Long ".repeat(20), "Engineer"]] as const) {
    assert.deepEqual(found((v) => (v.id = foundVacancyId(name, role))), []);
    assert.doesNotMatch(foundVacancyId(name, role), /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/);
  }
});

test("a candidate summary and an assessment are checked", () => {
  const candidate = (change: (value: Loose) => void): string[] => violations(validateCandidate, "candidate", change);
  assert.deepEqual(candidate((c) => c.skills.push({ name: "GraphQL", state: "backed" })), ['/skills/2/name: duplicate "GraphQL"']);
  assert.deepEqual(candidate((c) => (c.skills[0].state = "known")), ['/skills/0/state: must be one of ["backed","named"]']);
  assert.deepEqual(candidate((c) => (c.name = "A. Person")), ['/: unknown key "name"']);
  assert.deepEqual(
    candidate((c) => {
      for (const key of ["target_roles", "skills", "languages", "work_formats", "years_of_experience"]) c[key] = null;
      c.places = { apply: null, current: null, relocation: null };
    }),
    [],
  );

  const assessment = (change: (value: Loose) => void): string[] => violations(validateAssessment, "assessment", change);
  assert.deepEqual(assessment((a) => (a.fit = "great")), ['/fit: must be one of ["good","possible","poor"]']);
  assert.deepEqual(assessment((a) => (a.covered[0].profile_refs = [])), ["/covered/0/profile_refs: must NOT have fewer than 1 items"]);
  assert.deepEqual(assessment((a) => (a.restrictions[0].stops = null)), ['/restrictions/0/stops: must be one of ["yes","no","unknown"]']);
  assert.deepEqual(assessment((a) => (a.vacancy_sha256 = "abc")), ['/vacancy_sha256: must match pattern "^[0-9a-f]{64}$"']);
  assert.deepEqual(assessment((a) => (a.covered = a.missing = a.restrictions = null)), []);
});

test("a proposal of filters is checked", () => {
  const proposal = (change: (value: Loose) => void): string[] => violations(validateProposal, "proposal", change);
  assert.deepEqual(proposal((p) => (p.filters.countries = null)), ["/reasons/countries: must be null when the filter is"]);
  assert.deepEqual(proposal((p) => (p.reasons.languages = null)), ["/reasons/languages: must say why the filter is set"]);
  assert.deepEqual(proposal((p) => (p.filters.years_of_experience = { min: 5, max: 3 })), ["/filters/years_of_experience: the minimum 5 is above the maximum 3"]);
  assert.deepEqual(proposal((p) => (p.filters.limit = 100)), ['/filters: unknown key "limit"']);
  assert.deepEqual(proposal((p) => (p.filters.titles_include = null)), ["/filters/titles_include: must be array"]);
  assert.deepEqual(proposal((p) => (p.read[0].vacancy_id = "other")), ['/read/0/vacancy_id: "other" is not one of the examples']);
  assert.deepEqual(proposal((p) => (p.examples[1] = p.examples[0])), [`/examples/1/vacancy_id: duplicate "nimbus-shop-senior-frontend-engineer-cb70d32f51"`, '/titles_not_met/0/vacancy_id: "paperlane-design-engineer-76736fabd3" is not one of the examples', '/read/0/vacancy_id: "paperlane-design-engineer-76736fabd3" is not one of the examples']);
});
