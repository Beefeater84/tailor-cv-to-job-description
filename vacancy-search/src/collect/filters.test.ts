// The filters that a source leaves to code.
// Cases:
// - titles match by whole words next to each other, in any case, punctuation and spelling as one word or two; include terms are alternatives; exclude terms drop;
// - for each filter: a value inside passes, a value outside is dropped, a missing value passes;
// - countries: one wanted or unknown place is enough; a region with a wanted country passes; the code wins over the text;
// - excluded companies match without case and legal form, not by a part of the name;
// - only the named filters are applied, and not the limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FilterName, SearchFilters } from "../contract/index.ts";
import { postingFilter, titleMatcher } from "./filters.ts";
import type { CollectedPosting } from "./source.ts";
import { at, collected, searchFilters } from "./testing.ts";

const NOW = new Date("2026-12-20T09:00:00Z");

/** Whether each posting passes one filter. */
function passes<K extends Exclude<FilterName, "limit">>(name: K, value: SearchFilters[K], postings: Partial<CollectedPosting>[]): boolean[] {
  const filter = postingFilter(searchFilters({ [name]: value }), [name], NOW);
  return postings.map((change) => {
    const dropped = filter(collected("1", change));
    assert.ok(dropped === null || dropped === name);
    return dropped === null;
  });
}

const company = (change: Partial<CollectedPosting["company"]>): Partial<CollectedPosting> => ({ company: { ...collected("1").company, ...change } });

test("titles match by whole words in any case", () => {
  const matches = titleMatcher(["AI Engineer", "front-end developer", "C++"]);
  for (const title of ["Senior AI ENGINEER (m/w/d)", "Front End Developer", "A.I. Engineer", "Developer, C++/Rust", "Lead AI-Engineer", "Frontend Developer"]) assert.ok(matches(title), title);
  for (const title of ["AI Engineering Lead", "AI Software Engineer", "Engineer, AI", "C Developer", "C# Developer", ""]) assert.ok(!matches(title), title);
  for (const term of ["Full Stack Engineer", "Full-Stack Engineer", "fullstack engineer"]) for (const title of ["Fullstack Engineer", "Senior Full-Stack Engineer", "Full Stack Engineer, AI"]) assert.ok(titleMatcher([term])(title), `${term} / ${title}`);
  for (const [term, title] of [["Ops", "Dev Ops Engineer"], ["Dev", "Dev-Ops Engineer"], ["Stack Engineer", "Full Stack Engineer"], ["Back End", "Back  End Developer"], ["DevOps", "Dev\u2011Ops Lead"]] as const) assert.ok(titleMatcher([term])(title), `${term} / ${title}`);
  for (const [term, title] of [["Back End", "Head of Sales Back, End User"], ["Backend", "Back, End User"], ["Full Stack", "Full / Stack"], ["Ops", "DevOps Engineer"]] as const) assert.ok(!titleMatcher([term])(title), `${term} / ${title}`);
  assert.ok(titleMatcher(["Software Engineer, AI"])("Software Engineer - AI Tooling"));
  assert.ok(!titleMatcher(["Software Engineer, AI"])("Software Engineer, Applied AI"));
  assert.ok(titleMatcher(["Développeur"])("developpeur web"));
  assert.ok(!titleMatcher(["!!!"])("Engineer !!!"), "a term without words");

  assert.deepEqual(passes("titles_include", ["Engineer", "Developer"], [{ title: "Web developer" }, { title: "Designer" }]), [true, false]);
  assert.deepEqual(passes("titles_exclude", ["Intern", "Manager"], [{ title: "Internal Tools Engineer" }, { title: "Engineering manager" }]), [true, false]);
});

test("one wanted or unknown place is enough", () => {
  assert.deepEqual(
    passes("countries", ["PT", "ES"], [
      { locations: [at("Lisbon, Portugal")] },
      { locations: [at("Berlin, Germany"), at("Madrid")] },
      { locations: [at("Berlin, Germany"), at("Head office")] },
      { locations: [at("Remote, EMEA")] },
      { locations: [at("Worldwide")] },
      { locations: null },
      { locations: [at("Office 4", "PT")] },
      { locations: [at("Berlin, Germany"), at("Paris")] },
      { locations: [at("Remote, APAC")] },
      { locations: [at("Remote, Europe", "DE")] },
      { locations: [at("La Paz, Bolivia")] },
    ]),
    [true, true, true, true, true, true, true, false, false, false, false],
  );
  // The code of Germany is also the one of Delaware.
  assert.deepEqual(passes("countries", ["US"], [{ locations: [at("Office 4", "DE")] }, { locations: [at("Dover, DE")] }]), [false, true]);
});

test("a known value outside a filter is dropped and a missing one passes", () => {
  assert.deepEqual(passes("work_formats", ["remote", "hybrid"], [{ work_format: "hybrid" }, { work_format: null }, { work_format: "on_site" }]), [true, true, false]);
  assert.deepEqual(passes("languages", ["en"], [{ language: "en" }, { language: null }, { language: "de" }]), [true, true, false]);
  assert.deepEqual(
    passes("company_size", { min: 11, max: 200 }, [
      company({ size: { min: 51, max: 200 } }),
      company({ size: { min: 1, max: 11 } }),
      company({ size: null }),
      company({ size: { min: 1, max: 10 } }),
      company({ size: { min: 201, max: null } }),
    ]),
    [true, true, true, false, false],
  );
  const years = (min: number | null, max: number | null): Partial<CollectedPosting> => ({ years_of_experience: { min, max } });
  assert.deepEqual(passes("years_of_experience", { min: null, max: 4 }, [years(2, 5), years(null, 3), { years_of_experience: null }, years(5, 10), years(10, null)]), [true, true, true, false, false]);
  assert.deepEqual(
    passes("posted_within_days", 7, [{ published_on: "2026-12-20" }, { published_on: "2026-12-13" }, { published_on: null }, { published_on: "2026-12-12" }]),
    [true, true, true, false],
  );
  assert.deepEqual(passes("exclude_agencies", true, [company({ is_agency: false }), company({ is_agency: null }), company({ is_agency: true })]), [true, true, false]);
  assert.deepEqual(
    passes("companies_exclude", ["Oldharbour Staffing Ltd."], [company({ name: "Oldharbour" }), company({ name: "OLDHARBOUR  staffing" }), company({ name: "Oldharbour Staffing B.V." })]),
    [true, false, false],
  );
});

test("only the named filters are applied, and not the limit", () => {
  const filters = searchFilters({ limit: 1, languages: ["en"] });
  assert.equal(postingFilter(filters, [], NOW)(collected("1", { title: "Cook", language: "de" })), null);
  const filter = postingFilter(filters, ["limit", "titles_include"], NOW);
  const dropped = ["Engineer", "Cook", "Engineer", "Cook", "Engineer"].map((title) => filter(collected("1", { title })));
  assert.deepEqual(dropped, [null, "titles_include", null, "titles_include", null]);
});
