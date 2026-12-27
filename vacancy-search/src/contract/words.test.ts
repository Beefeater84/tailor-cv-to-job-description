// How names are compared.
// Cases:
// - words ignore case, accents and punctuation, and keep "C++" and "C#";
// - a company is the same without its legal form, which alone stays a name;
// - a title is the same without a gender mark; other words in brackets tell titles apart; no name gives an empty key;
// - countries, regions and work formats at the end of a title make no difference; cities, teams and other words do.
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

test("a title is the same without the countries and work formats at its end", () => {
  const key = vacancyKey("Acorn", "Staff AI Engineer, Maps AI/ML");
  for (const end of [" | Germany | Remote", " | Ireland | Remote", " - Remote - US", " (Remote, EMEA)", ", United Kingdom (m/w/d)", " \u2013 Remote in Germany or Spain", " [Hybrid]", " | U.S.", " | Bosnia and Herzegovina", " | On-site", " | Singapore", " | (USA/Canada)"]) {
    assert.equal(vacancyKey("Acorn", `Staff AI Engineer, Maps AI/ML${end}`), key, end);
  }
  for (const end of [", Berlin team", ", Search", ", Germany Sales", " | Remote Sensing", " - Join us", " | DE", ", Berlin"]) {
    assert.notEqual(vacancyKey("Acorn", `Staff AI Engineer, Maps AI/ML${end}`), key, end);
  }
  assert.notEqual(vacancyKey("Acorn", "AI Engineer, Berlin team"), vacancyKey("Acorn", "AI Engineer, Search"));
  // Places before the end belong to the title, and a title of nothing but places stays one.
  assert.notEqual(vacancyKey("Acorn", "Germany Lead | Remote"), vacancyKey("Acorn", "Spain Lead | Remote"));
  assert.notEqual(vacancyKey("Acorn", "Germany"), vacancyKey("Acorn", "Spain"));
});
