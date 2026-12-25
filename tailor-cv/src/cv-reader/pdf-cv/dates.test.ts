// Dates and periods: both ends come from one range of the text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CvText } from "./backing.ts";
import { findPeriod, isDateLine, parseDates } from "./dates.ts";
import type { PeriodCheck } from "./dates.ts";

function read(text: string, start: string, end: string, quotes = [text]): PeriodCheck {
  const cv = new CvText(text);
  return findPeriod(cv.text, parseDates(cv.text), quotes.flatMap((quote) => cv.find(quote)), { start, end });
}

test("a period is read in the usual forms", () => {
  const forms: [string, string, string][] = [
    ["Mar 2021 – Present", "2021-03", "present"],
    ["Mar – Jun 2021", "2021-03", "2021-06"],
    ["03 – 06/2021", "2021-03", "2021-06"],
    ["September 5, 2021 to 03/2022", "2021-09", "2022-03"],
    ["01.03.2021 – 30.04.2022", "2021-03", "2022-04"],
    ["2021-03 – 2022-01", "2021-03", "2022-01"],
    ["2018 – 03/2021", "2018", "2021-03"],
    ["März 2020 bis heute", "2020-03", "present"],
    ["с марта 2020 – настоящее время", "2020-03", "present"],
    ["since 2020", "2020", "present"],
    ["2020 –", "2020", "present"],
    ["Mar ’21 – May ’22", "2021-03", "2022-05"],
    ["Mar 2021 –\nJun 2022", "2021-03", "2022-06"],
    ["2019–21", "2019", "2021"],
    ["2019/2020", "2019", "2020"],
    ["Mar 2019 – 21", "2019-03", "2021"],
    ["Mar 19 – May 20", "2019-03", "2020-05"],
    ["Mar 19 – May 20, 2021", "2021-03", "2021-05"],
    ["Mar 2021 – Jun 2022", "2021", "2022"],
    ["2021", "2021", "2021"],
    ["June 2021", "2021-06", "2021-06"],
  ];
  for (const [text, start, end] of forms) assert.ok(read(text, start, end).found, `${text}: ${start} to ${end}`);
});

test("the ends of a period cannot come from two places, and a range cannot be cut", () => {
  const no: [string, string, string, string[]?][] = [
    ["Jan 2020 – Mar 2021, founded in 2008", "2008", "2021-03"],
    ["Jan 2020 – Mar 2021, founded in 2008", "2008", "2008"],
    ["Jan 2020 – Mar 2021, currently a partner", "2020-01", "present"],
    ["2008\nJan 2020 – Mar 2021", "2008", "2021-03", ["2008", "Jan 2020 – Mar 2021"]],
    ["Mar 2021 – Present", "2021-03", "2021-03"],
    ["Mar 2021 – Present", "2021-03", "2021-03", ["Mar 2021"]],
    ["2018, 2021", "2018", "2018"],
    ["2020 – 2022", "2020", "present"],
    ["2020", "2020", "present"],
    ["2020", "2020-03", "2020-03"],
    ["2020 – 2022", "2022", "2020"],
    ["2019 – 20 developers", "2019", "2020"],
    ["Marketing 2021", "2021-03", "2021-03"],
  ];
  for (const [text, start, end, quotes] of no) {
    const result = read(text, start, end, quotes);
    assert.equal(result.found, null, `${text}: ${start} to ${end}`);
    assert.ok(!result.found && !result.unreadable, text);
  }
});

test("a form with two readings is uncertain, an unknown one is a question", () => {
  const twice = read("2009–11", "2009", "2011");
  assert.ok(twice.found && twice.uncertain);
  assert.ok(read("2009-11 – 2010-02", "2009-11", "2010-02").found);
  for (const text of ["2020 – ahorita", "MMXX"]) {
    const result = read(text, "2020", "present");
    assert.ok(!result.found && result.unreadable, text);
  }
});

test("days, words for a year and other signs between two dates are read", () => {
  const forms: [string, string, string][] = [
    ["1 Feb 2020 – 31 Mar 2021", "2020-02", "2021-03"],
    ["1st February 2020 to 31st March 2021", "2020-02", "2021-03"],
    ["2019 г. – 2021 г.", "2019", "2021"],
    ["март 2019 г. — май 2020 г.", "2019-03", "2020-05"],
    ["март 2019 г. — настоящее время", "2019-03", "present"],
    ["с 2019 года по 2021 год", "2019", "2021"],
    ["02/15/2020 – 04/20/2021", "2020-02", "2021-04"],
    ["15/02/2020 – 20/04/2021", "2020-02", "2021-04"],
    ["2019 -- 2021", "2019", "2021"],
    ["2019 → 2021", "2019", "2021"],
    ["Mar 2019 -- Present", "2019-03", "present"],
    ["2019 alkaen", "2019", "present"],
    ["2019 – nykyinen", "2019", "present"],
  ];
  for (const [text, start, end] of forms) {
    const result = read(text, start, end);
    assert.ok(result.found && !result.uncertain, `${text}: ${start} to ${end}`);
  }
});

test("other dates than those of the new forms are still a contradiction", () => {
  const no: [string, string, string][] = [
    ["1 Feb 2020 – 31 Mar 2021", "2020-03", "2021-03"],
    ["1 Feb 2020 – 31 Mar 2021", "2020-02", "present"],
    ["2019 г. – 2021 г.", "2019", "2022"],
    ["02/15/2020 – 04/20/2021", "2020-03", "2021-04"],
    ["2019 -- 2021", "2019", "present"],
    ["2019 → 2021", "2019", "2019"],
    ["2019 alkaen", "2019", "2019"],
  ];
  for (const [text, start, end] of no) {
    const result = read(text, start, end);
    assert.ok(!result.found && !result.unreadable, `${text}: ${start} to ${end}`);
  }
});

test("a date with the day and the month in either order is uncertain in both readings", () => {
  for (const [start, end] of [["2020-01", "2021-03"], ["2020-02", "2021-04"]] as const) {
    const result = read("01/02/2020 – 03/04/2021", start, end);
    assert.ok(result.found && result.uncertain, start);
  }
  const wrong = read("01/02/2020 – 03/04/2021", "2020-05", "2021-03");
  assert.ok(!wrong.found && !wrong.unreadable);
});

test("two dates with an unknown short text between them are a question", () => {
  for (const text of ["Q1 2019 – Q3 2020", "2019 thru to 2020", "2019 ⇒ 2020", "Spring 2019 – Autumn 2020"]) {
    const result = read(text, "2019", "2020");
    assert.ok(result.found || result.unreadable, text);
    const alone = read(text, "2019", "2019");
    assert.ok(!alone.found && alone.unreadable, `${text}: one of the two`);
  }
});

test("a line of only dates", () => {
  assert.ok(isDateLine("Mar 2021 - Present") && isDateLine("(2019 - 2021)"));
  assert.ok(!isDateLine("Porto, 2018") && !isDateLine("Porto"));
});
