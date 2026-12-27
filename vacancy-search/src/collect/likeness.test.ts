// How alike two texts are.
// Cases:
// - a copy, a copy in another format and a copy for another city are alike; two openings of one company are not;
// - the share is exact for texts of every length around the size of a machine word, and the order of words counts;
// - a paragraph has the same words in HTML, plain text and Markdown;
// - texts that share only usual paragraphs are not the same opening; a text with more to say is;
// - hundreds of comparisons of long texts take a moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALIKE, likeness, openingText, paragraphsOf, sameOpening, textWords } from "./likeness.ts";
import { toMarkdown } from "./markdown.ts";
import { BILLING, BILLING_PORTO, MAPS } from "./testing.ts";

const compare = (a: string, b: string): number => likeness(textWords(a), textWords(b));

test("copies are alike and different openings are not", () => {
  assert.equal(compare(BILLING, BILLING), 1);
  assert.equal(compare(BILLING, `**${BILLING.toUpperCase().replaceAll("- ", "\n* ")}**`), 1);
  assert.equal(compare("Read [our page](https://acorn.example/a/b?c=d) now", "Read our page now"), 1);
  const city = compare(BILLING, BILLING_PORTO);
  assert.ok(city > 0.85 && city < 1, String(city));
  assert.ok(compare(BILLING, MAPS) < ALIKE);
  assert.equal(compare("...", "!!!"), 1);
  assert.equal(compare("...", "word"), 0);
});

test("the share of common words is exact", () => {
  /** The textbook algorithm. */
  const slow = (a: string[], b: string[]): number => {
    let row = new Array<number>(a.length + 1).fill(0);
    for (const word of b) {
      const next = [0];
      a.forEach((other, i) => next.push(other === word ? row[i]! + 1 : Math.max(next[i]!, row[i + 1]!)));
      row = next;
    }
    return (2 * row[a.length]!) / (a.length + b.length);
  };
  let compared = 0;
  for (const length of [1, 31, 32, 33, 64, 65, 200]) {
    for (const step of [3, 5, 7, 11]) {
      const a = Array.from({ length }, (_, i) => `w${(i * i) % 23}`);
      const b = a.map((word, i) => (i % step === 0 ? `w${i % 23}` : word)).slice(length % step);
      const expected = slow(a, b);
      const actual = compare(a.join(" "), b.join(" "));
      if (actual === 0) assert.ok(expected < ALIKE);
      else {
        assert.equal(actual, expected);
        compared++;
      }
    }
  }
  assert.ok(compared > 10);
  const list = Array.from({ length: 100 }, (_, i) => `w${i}`);
  assert.ok(compare(list.join(" "), [...list].reverse().join(" ")) < 0.05, "the same words in another order");
});

test("long texts are compared fast", () => {
  // The same words in another order: the quick check cannot tell them apart.
  const long = Array.from({ length: 1500 }, (_, i) => `w${i % 300}`);
  const a = textWords(long.join(" "));
  const b = textWords([...long].reverse().join(" "));
  const started = Date.now();
  for (let i = 0; i < 1000; i++) likeness(a, b);
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});

test("a paragraph is the same in every format", () => {
  const html = "<h2>You&nbsp;bring</h2>\n<ul><li><p>Caf&#233; &amp; <b>bar</b></p></li><li>3 years\nof <a href='https://a.example'>Rust</a></li></ul><ol><li>First</li></ol>Bye<br>now";
  const expected = ["you bring", "cafe bar", "3 years of rust", "first", "bye", "now"];
  assert.deepEqual(paragraphsOf({ format: "html", value: html }), expected);
  assert.deepEqual(paragraphsOf({ format: "text", value: toMarkdown({ format: "html", value: html }) }), expected);
});

test("usual paragraphs do not make openings the same", () => {
  const lines = (name: string, count: number): string => Array.from({ length: count }, (_, i) => `${name}${i}`).join(" ");
  const usual = lines("usual", 200);
  const isShared = (paragraph: string): boolean => paragraph === usual;
  const compare = (a: string, b: string): number => sameOpening(openingText(`${usual}\n\n${a}`), openingText(`${usual}\n\n${b}`), isShared);
  assert.equal(compare(lines("a", 40), lines("b", 40)), 0);
  assert.ok(compare(`${lines("a", 40)}`, "Porto") >= ALIKE);
  assert.ok(compare(lines("a", 25), lines("b", 25)) >= ALIKE);
  assert.ok(compare(`${lines("a", 200)} ${lines("b", 40)}`, `${lines("a", 200)} ${lines("c", 40)}`) >= ALIKE);
});
