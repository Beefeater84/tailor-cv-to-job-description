// Browser logic of the found list that needs no DOM: choosing, searching and sorting, the facts of a row, and the text of
// a vacancy, which comes from outside and is shown as text.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FoundEntry } from "./found.ts";
import { agoText, chooseFound, factsOf, salaryText, textBlocks, yearsText } from "./public/found-view.js";

const entry = (id: string, change: Partial<FoundEntry> = {}): FoundEntry => ({
  id, mark: "new", vacancy_id: null, title: "Engineer", company: "Acorn", is_agency: null, url: null, places: [], work_format: null, salary: null, seniority: null,
  years_of_experience: null, language: null, published_on: null, first_seen_at: "2026-12-10T10:00:00.000Z", last_seen_at: "2026-12-10T10:00:00.000Z", sources: ["lever"], ...change,
});
const list = [
  entry("1", { company: "birch", published_on: "2026-12-01" }),
  entry("2", { company: "Acorn", published_on: "2026-12-20", title: "Map Engineer", places: ["Málaga, Spain"], work_format: "on_site" }),
  entry("3", { company: "Cedar" }),
  entry("4", { mark: "hidden" }),
];
const ids = (choice: Partial<Parameters<typeof chooseFound>[1]>): string => chooseFound(list, { mark: "new", query: "", sort: "date", ...choice }).map(({ id }) => id).join("");

test("the list is chosen by mark, words and order", () => {
  assert.deepEqual([ids({}), ids({ sort: "company" }), ids({ mark: "hidden" }), ids({ mark: "taken" })], ["231", "213", "4", ""]);
  assert.deepEqual([ids({ query: " malaga  MAP " }), ids({ query: "acorn office" }), ids({ query: "map cedar" })], ["2", "2", ""]);
  assert.equal(ids({ sort: "fit", places: new Map([["3", 0], ["1", 1]]) }), "312", "one without a place comes last");
  assert.equal(ids({ sort: "similar", places: new Map([["1", 0], ["3", 1]]) }), "132");
});

test("the facts of a row", () => {
  const now = new Date(2026, 11, 27, 9);
  assert.deepEqual(["2026-12-28", "2026-12-27", "2026-12-26", "2026-12-20", "2026-12-01", "2026-06-27"].map((day) => agoText(day, now)), ["today", "today", "yesterday", "7 days ago", "4 weeks ago", "6 months ago"]);
  assert.equal(salaryText({ min: 60_000, max: 90_500, currency: "EUR", period: "year" }), "60k–91k EUR a year");
  assert.equal(salaryText({ min: 40, max: null, currency: "USD", period: "hour" }), "from 40 USD an hour");
  assert.deepEqual([yearsText({ min: 3, max: null }), yearsText({ min: null, max: 1 }), yearsText({ min: 2, max: 5 })], ["3+ years", "up to 1 year", "2–5 years"]);
  assert.deepEqual(factsOf(entry("1", { places: ["Porto", "Lisbon", "Berlin"], work_format: "hybrid" }), now), ["Porto and 2 more places", "hybrid", "found 2 weeks ago"]);
});

test("a description becomes blocks of plain text", () => {
  const markdown = "### About _us_\n\nWe **build** [tools](https://a.example/x_(y)) in C\\+\\+ and node_modules.\nSecond line\n\n**What you do**\n\n- One\n- Two\n  goes on\n\n1. First\n\n---\n<script>alert(1)</script>";
  assert.deepEqual(textBlocks(markdown).map(({ kind, text }) => `${kind}: ${text}`), [
    "heading: About us",
    "text: We build tools in C++ and node_modules.\nSecond line",
    "heading: What you do",
    "item: One",
    "item: Two goes on",
    "item: First",
    "text: <script>alert(1)</script>",
  ]);
  assert.deepEqual(textBlocks(""), []);
});
