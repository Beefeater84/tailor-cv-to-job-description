// What counts as shown by the text of the CV.
import assert from "node:assert/strict";
import { test } from "node:test";
import { contains, containsAddress, containsDate, containsLevel, containsPhone, periodProblem } from "./backing.ts";

test("a passage matches over line breaks, broken words and typographic characters", () => {
  const text = "Led the devel-\nopment of a full-\nstack app – the “Hub”\n\nfor the team’s  ﬁrst users";
  for (const passage of [
    "Led the development of a full-stack app",
    "Led the devel- opment",
    "Led the devel-\nopment",
    'app - the "Hub" for the team\'s first users',
    "• Led the",
  ]) {
    assert.ok(contains(text, passage), passage);
  }
  for (const passage of ["Led the design", "led the", "Led app", "", "–"]) assert.ok(!contains(text, passage), passage);
  assert.ok(contains(text, "led THE", { ignoreCase: true }));
});

test("a passage matches whole words only", () => {
  assert.ok(!contains("JavaScript", "Java"));
  assert.ok(!contains("C++ and C#", "C"));
  assert.ok(contains("C++ and C#", "C++") && contains("C++ and C#", "C#") && contains(".NET, Go", ".NET"));
  assert.ok(contains("React-based", "React"));
  assert.ok(!contains("by 135%", "35%"));
});

test("addresses and phones match as a CV writes them", () => {
  assert.ok(containsAddress("see linkedin.com/in/mira", "https://www.linkedin.com/in/mira/"));
  assert.ok(!containsAddress("see linkedin.com/in/mira", "https://www.linkedin.com/in/other"));
  assert.ok(containsPhone("+1 (555) 010-0199", "+1 555 010 0199"));
  assert.ok(!containsPhone("+1 (555) 010-0199", "+1 555 010 0198"));
});

test("dates match in digits and with the name of the month", () => {
  const yes: [string, string][] = [
    ["Mar 2021 – Present", "2021-03"],
    ["Mar – Jun 2021", "2021-03"],
    ["September 5, 2021", "2021-09"],
    ["03/2021", "2021-03"],
    ["2021-03 – 2022-01", "2022-01"],
    ["01.03.2021", "2021-03"],
    ["Mar ’21", "2021-03"],
    ["März 2021", "2021-03"],
    ["с марта 2021", "2021-03"],
    ["Summer 2021", "2021"],
    ["03/21", "2021"],
  ];
  const no: [string, string][] = [
    ["Mar 2020 – Jun 2021", "2021-03"],
    ["2021", "2021-03"],
    ["2018 – 03/2021", "2018-03"],
    ["13/2021", "2021-03"],
    ["12021", "2021"],
    ["Marketing 2021", "2021-03"],
  ];
  for (const [quote, date] of yes) assert.ok(containsDate(quote, date), `${quote} has ${date}`);
  for (const [quote, date] of no) assert.ok(!containsDate(quote, date), `${quote} has no ${date}`);
});

test("a period needs both ends in the quote", () => {
  const ends = (end: string, quote: string): string | null => periodProblem({ start: "2020", end }, quote);
  for (const quote of ["2020 – Present", "2020 – heute", "seit 2020", "2020 –", "2020 – jatkuu"]) {
    assert.equal(ends("present", quote), null, quote);
  }
  for (const quote of ["2020", "2020 – 2022", "2020 – Mar 2022"]) assert.match(ends("present", quote) ?? "", /goes on/, quote);
  assert.match(ends("2023", "2020 – 2022") ?? "", /the end "2023"/);
  assert.match(ends("2019", "2019 – 2020") ?? "", /ends before/);
});

test("a language level is the code or a word for native", () => {
  assert.ok(containsLevel("English (C1)", "C1") && containsLevel("Deutsch: Muttersprache", "native"));
  assert.ok(!containsLevel("English (fluent)", "C1") && !containsLevel("English (C1)", "native"));
});
