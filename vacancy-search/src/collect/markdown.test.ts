// The text of a posting as Markdown.
// Cases:
// - HTML keeps headings, lists, bold text and links; the highest heading is level 3; scripts and images are left out;
// - plain text keeps paragraphs and lists; bullets of any kind become `- `, also when a bullet is alone on its line;
// - control and invisible characters are removed;
// - a non-empty input never gives an empty result; whitespace does;
// - very deep and very long input is converted in a moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toMarkdown } from "./markdown.ts";

const html = (value: string): string => toMarkdown({ format: "html", value });
const text = (value: string): string => toMarkdown({ format: "text", value });

test("HTML keeps its headings and lists", () => {
  assert.equal(
    html(
      "<h1>Role</h1><p>We&nbsp;need <strong>TypeScript</strong>.<br>Now.</p><h2>You\n bring</h2><ul>\n<li><p>React</p></li>\n<li>Tests<ul><li>unit</li><li>browser</li></ul></li></ul>" +
        '<ol start="3"><li>Call</li><li>Offer</li></ol><p><a href="https://acorn.example/">More</a></p><script>alert(1)</script><style>p{}</style><img src="data:x" alt="Logo">',
    ),
    "### Role\n\nWe need **TypeScript**.\nNow.\n\n#### You bring\n\n- React\n- Tests\n  - unit\n  - browser\n\n3. Call\n4. Offer\n\n[More](https://acorn.example/)",
  );
});

test("plain text keeps its paragraphs and lists", () => {
  assert.equal(
    text("About us\r\n\r\n\r\n\r\n    We build maps.  \nYou bring:\n• React\n  ◦ hooks\n* Tests\n– Care\n•\nHumour\n\n1. Call\n2. Offer\n-5 degrees outside\n---\nBye"),
    "About us\n\nWe build maps.\nYou bring:\n- React\n  - hooks\n- Tests\n- Care\n- Humour\n\n1. Call\n2. Offer\n-5 degrees outside\n---\nBye",
  );
  assert.equal(text("a\u0000b\u200bc\u00a0d\ufeff"), "abc d");
});

test("the result is empty only for whitespace", () => {
  for (const value of ["a < b", "<p></p>", "<img src=x>", "<", "•", "---", "&nbsp;", "\u200b", "<script>x</script>"]) {
    assert.notEqual(html(value), "", value);
    assert.notEqual(text(value), "", value);
  }
  for (const value of ["", " \n\t "]) assert.equal(html(value) + text(value), "");
});

test("extreme input is converted in a moment", () => {
  const started = Date.now();
  assert.equal(html(`${"<div><b>".repeat(20_000)}Deep text`), "Deep text");
  for (const part of ["<b>", "<", "&nbsp;", "<li>a</li>", "](", "* ", "•\n", "<p>a", "\n "]) {
    html(part.repeat(50_000 / part.length));
    text(part.repeat(50_000 / part.length));
  }
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
});
