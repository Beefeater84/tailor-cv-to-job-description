import assert from "node:assert/strict";
import { test } from "node:test";
import { compareText } from "./compare.ts";
import type { Row, Span } from "./layout.ts";
import type { PdfChar } from "./pdf-content.ts";

const rows = (...texts: string[]): Row[] => texts.map((text, i) => ({ kind: "paragraph", spans: [{ path: `/${i}`, text }], right: null }));

/** The characters of a page with these lines. */
const page = (...lines: string[]): PdfChar[] =>
  lines.flatMap((text, i) => [...text].map((character, k) => ({ text: character, page: 1, baseline: 20 * (i + 1), size: 10, startsLine: k === 0 })));

const differences = (cv: string[], pdf: string[]): unknown => compareText(rows(...cv), page(...pdf)).differences;

test("line breaks, spaces, broken words and hyphenation do not count", () => {
  assert.deepEqual(differences(["One  two\nthree", "four"], ["One two", "three", "four"]), []);
  assert.deepEqual(differences(["https://example.com/long"], ["https://exam", "ple.com/long"]), []);
  assert.deepEqual(differences(["international team"], ["inter-", "national team"]), []);
  assert.deepEqual(differences(["well-known tool"], ["well-", "known tool"]), []);
  assert.deepEqual(differences(["re\u00adsume zero\u200bwidth", "Zoe\u0308"], ["resume zerowidth", "Zoë"]), []);
});

test("a missing, added, changed or moved text is a difference", () => {
  assert.deepEqual(differences(["raised sales by 12% in a year"], ["raised sales by 15% in a year"]), [{ expected: "2", found: "5" }]);
  assert.deepEqual(differences(["first text", "second text"], ["first text"]), [{ expected: " second text", found: "" }]);
  assert.deepEqual(differences(["first text"], ["first text", "hidden words"]), [{ expected: "", found: " hidden words" }]);
  assert.deepEqual(differences(["two words here"], ["twowords here"]), [{ expected: " ", found: "" }]);
  assert.notDeepEqual(differences(["first paragraph", "second paragraph"], ["second paragraph", "first paragraph"]), []);
});

test("texts after a difference are still found", () => {
  const cv = rows("the first line of the text", "the second line of the text");
  const { places } = compareText(cv, page("the ????? line of the text", "the second line of the text"));
  const second = cv[1]?.spans[0];
  assert.ok(second);
  assert.equal(places.get(second)?.[0]?.baseline, 40);
});

test("texts after a long missing or added block are still found", () => {
  const block = Array.from({ length: 80 }, (_, i) => `sentence number ${i} of a long section that is not on the page`);
  const [before, after] = ["the first line of the text", "Example University, a degree in mathematics"];
  const cv = rows(before, ...block, after);
  const missing = compareText(cv, page(before, after));
  assert.equal(missing.differences.length, 1);
  assert.equal(missing.places.get(cv.at(-1)?.spans[0] as Span)?.[0]?.baseline, 40);
  const short = rows(before, after);
  const added = compareText(short, page(before, ...block, after));
  assert.equal(added.differences.length, 1);
  assert.equal(added.places.get(short[1]?.spans[0] as Span)?.[0]?.baseline, 20 * 82);
});
