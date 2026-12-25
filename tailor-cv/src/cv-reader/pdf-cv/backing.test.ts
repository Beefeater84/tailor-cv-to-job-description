// What counts as shown by the text of the CV: whole words, numbers, addresses, and the level of each language.
import assert from "node:assert/strict";
import { test } from "node:test";
import { contains, CvText, hasAddress, hasPhone, isNegated, languageLevels, namesSkill, namesWorkFormat } from "./backing.ts";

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

test("a soft hyphen at the end of a line and a slash before one do not break a word", () => {
  assert.ok(contains("the devel\u00AD\nopment of it", "development"));
  assert.ok(contains("a soft\u00ADware", "software"));
  assert.ok(contains("Set up CI/\nCD for all", "CI/CD") && contains("Set up CI/\nCD for all", "CI/ CD"));
});

test("a passage matches whole words, numbers and ranges only", () => {
  const no: [string, string][] = [
    ["JavaScript", "Java"],
    ["C++ and C#", "C"],
    ["by 135%", "35%"],
    ["uptime of 99.9%", "9%"],
    ["uptime of 99.9%", "99"],
    ["$1,200,000 in sales", "$1"],
    ["$1,200,000 in sales", "1,200,000"],
    ["1 200 000 users", "200 000"],
    ["1,000+ users", "1,000"],
    ["35 % faster", "35"],
    ["1–2 hours", "2"],
    ["mira.holt@example.com", "holt@example.com"],
    ["ASP.NET", "ASP"],
  ];
  for (const [text, passage] of no) assert.ok(!contains(text, passage), `${passage} in ${text}`);
  const yes: [string, string][] = [
    ["C++ and C#", "C++"],
    ["C++ and C#", "C#"],
    [".NET, Go", ".NET"],
    ["React-based", "React"],
    ["React.js", "React"],
    ["React+Redux", "React"],
    ["in 2021, 35%.", "35%"],
    ["1 200 000 users", "1 200 000"],
  ];
  for (const [text, passage] of yes) assert.ok(contains(text, passage), `${passage} in ${text}`);
});

test("addresses are compared as a whole", () => {
  assert.ok(hasAddress("see linkedin.com/in/mira", "https://www.linkedin.com/in/mira/"));
  assert.ok(hasAddress("https://www.linkedin.com/in/ann-\nlee", "https://www.linkedin.com/in/ann-lee"));
  assert.ok(hasAddress("Lisbon · mira.holt@example.com · x", "mira.holt@example.com"));
  assert.ok(!hasAddress("mira.holt@example.com", "holt@example.com"));
  assert.ok(!hasAddress("https://www.linkedin.com/in/ann-lee-dev", "https://www.linkedin.com/in/ann-lee"));
});

test("a phone is a whole number and not dates", () => {
  assert.ok(hasPhone("+1 (555) 010-0199", "+1 555 010 0199"));
  assert.ok(!hasPhone("+1 (555) 010-0199", "555 010 0199"));
  assert.ok(!hasPhone("Northwind 2018 – 2021", "20182021"));
  assert.ok(!hasPhone("Northwind 03/2018 – 02/2021", "032018022021"));
});

test("a level belongs to the language before it", () => {
  const levels = (text: string, name: string, quote = text): string[] | null => {
    const cv = new CvText(text);
    return languageLevels(cv, cv.find(quote), name);
  };
  const line = "German (A2), English (C1), Portuguese (native), Spanish (fluent)";
  assert.deepEqual(levels(line, "German"), ["A2"]);
  assert.deepEqual(levels(line, "English"), ["C1"]);
  assert.deepEqual(levels(line, "Portuguese"), ["native"]);
  assert.deepEqual(levels(line, "Spanish"), []);
  assert.deepEqual(levels("Deutsch: Muttersprache", "German"), ["native"]);
  assert.deepEqual(levels("Languages: English\nC1", "English"), ["C1"]);
  assert.deepEqual(levels("English (non-native)", "English"), []);
  assert.equal(levels("German (A2), English (C1)", "German", "English (C1)"), null);
  assert.deepEqual(levels("German, English (C1)", "German"), []);
});

test("a level before the language belongs to it", () => {
  const levels = (text: string, name: string, quote = text): string[] | null => {
    const cv = new CvText(text);
    return languageLevels(cv, cv.find(quote), name);
  };
  assert.deepEqual(levels("Native English speaker", "English"), ["native"]);
  assert.deepEqual(levels("Native English speaker, C1 German", "English"), ["native"]);
  assert.deepEqual(levels("Native English speaker, C1 German", "German"), ["C1"]);
  assert.deepEqual(levels("English (C1), native German", "English"), ["C1"]);
  assert.deepEqual(levels("English (C1), native German", "German"), ["native"]);
  assert.deepEqual(levels("English C1 German B2", "German"), ["B2"]);
  assert.deepEqual(levels("English C1 German B2", "English"), ["C1"]);
  assert.deepEqual(levels("Non-native English speaker", "English"), []);
  assert.deepEqual(levels("suomi – äidinkieli", "Finnish"), ["native"]);
  assert.deepEqual(levels("Svenska: modersmål", "Swedish"), ["native"]);
});

test("a skill in lower case is an entry of a list", () => {
  for (const skill of ["React", "Go", "R"]) assert.ok(namesSkill("python, react, go, r, sql", skill), skill);
  assert.ok(namesSkill("Stack: react, node", "React") && namesSkill("python | go", "Go"));
  assert.ok(!namesSkill("we react to incidents, and go live", "React") && !namesSkill("we react to incidents, and go live", "Go"));
});

test("a skill that is an ordinary word matches by case", () => {
  assert.ok(namesSkill("Go, Python", "Go") && namesSkill("typescript", "TypeScript"));
  assert.ok(!namesSkill("ready to go live", "Go") && !namesSkill("ready to go live", "go"));
  assert.ok(!namesSkill("a react to it, in r", "R"));
});

test("a negated skill and a work format without a word are seen", () => {
  const negated = (text: string, skill: string): boolean => {
    const cv = new CvText(text);
    const [place] = cv.find(skill);
    assert.ok(place);
    return isNegated(cv, place);
  };
  assert.ok(negated("Did not\nmanage Kubernetes", "Kubernetes") && negated("No experience with Go", "Go"));
  assert.ok(!negated("Did not stop. Managed Kubernetes", "Kubernetes"));
  assert.ok(namesWorkFormat("Hybrid in Helsinki", "hybrid") && !namesWorkFormat("Helsinki", "remote"));
});
