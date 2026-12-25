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

test("a line of only dates", () => {
  assert.ok(isDateLine("Mar 2021 - Present") && isDateLine("(2019 - 2021)"));
  assert.ok(!isDateLine("Porto, 2018") && !isDateLine("Porto"));
});
