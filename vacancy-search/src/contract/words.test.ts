// How names are compared.
// Cases:
// - words ignore case, accents and punctuation, and keep "C++" and "C#";
// - a company is the same without its legal form, which alone stays a name;
// - a title is the same without a gender mark; other words in brackets tell titles apart; no name gives an empty key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { companyKey, vacancyKey, words } from "./index.ts";

test("words are compared without case, accents and punctuation", () => {
  assert.deepEqual(words("Sr. Développeur C++/C# – Łódź, U.S. (Node.js)"), ["sr", "developpeur", "c++", "c#", "lodz", "us", "node", "js"]);
  assert.deepEqual(words(" — "), []);
});

test("a company is the same without its legal form", () => {
  for (const name of ["Acorn", "ACORN Inc.", "Acorn GmbH & Co. KG", "Acorn, S.r.o.", "Acorn B.V.", "Acorn Sp. z o.o."]) assert.equal(companyKey(name), "acorn", name);
  assert.equal(companyKey("AG"), "ag");
  assert.equal(companyKey("★"), "★");
});

test("a title is the same without a gender mark", () => {
  const key = vacancyKey("Acorn", "AI Engineer");
  for (const title of ["AI Engineer (m/w/d)", "ai engineer m/f/x", "AI-Engineer (all genders)", "AI Engineer [H/F]"]) assert.equal(vacancyKey("Acorn Ltd", title), key, title);
  for (const title of ["AI Engineer (Maps)", "AI Engineer II", "Engineer AI", "AI Engineer D"]) assert.notEqual(vacancyKey("Acorn", title), key, title);
  assert.notEqual(vacancyKey("Acorn", "★"), vacancyKey("Acorn", "☆"));
});
