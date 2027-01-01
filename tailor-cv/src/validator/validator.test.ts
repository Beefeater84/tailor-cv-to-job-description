// The validator and the humanizer on the example data, with the judge and the writer played by the test.
// Cases:
// - every card has a check, and a card without one stops the check;
// - a clean CV passes; the agent gets its texts as untrusted data;
// - each planted violation is reported under its rule, by code or by the judge;
// - an invented number, a skill without work and a wrong city block the CV; so does what the judge finds;
// - the judge: a quote that is not in the text, a missing, a double or a made-up verdict is refused, all at once;
// - a missing fact needs a question on record; without one it is a question for the candidate;
// - after an edit only what changed is judged again;
// - the writer gets the failures at most twice, then the CV is blocked; "a fact is missing" is a question, not a pass;
// - the humanizer gets texts and style only; it cannot change a number; an edit that breaks a rule is taken back;
// - an override by refs takes the place out, one by subject is for the judge;
// - the PDF: pending rules get their result, one return to the writer, a report about other files is ignored;
// - scores, weights in the EU, warnings; a wish of the candidate starts the rounds again;
// - a title nobody backs and a skill the profile has cannot be declined; one answer is about one finding;
// - a PDF that is gone or replaced is made again; a question asked during a check is not lost;
// - only the edits a failure is about are taken back;
// - a keyword in another form passes in part, and the writer is asked for the exact one until it declines;
// - numbers, copied words, regions, time zones.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cvDraft } from "../contract/index.ts";
import type { CvDraft, CvReport, TailoredCv } from "../contract/index.ts";
import { currentInputs, groupStatus, hashOf, readCv, readReport, recordProfileQuestions } from "../storage/index.ts";
import { GROUP, exampleRoot } from "../storage/testing.ts";
import type { Loose } from "../storage/testing.ts";
import { ruleCards } from "../writer/cards.ts";
import { acceptCvRevision, nextStep, prepareCv, writerStepOf } from "../writer/index.ts";
import { planChecks } from "./evaluate.ts";
import { RULE_CHECKS, acceptCheck, acceptHumanize, prepareCheck, prepareHumanize } from "./index.ts";
import { checkName, declinedAt, nextRepair } from "./repairs.ts";
import { NOT_CHECKED } from "./rules.ts";
import { answer, changeCv, check, input, verdicts } from "./testing.ts";
import type { Planted } from "./testing.ts";
import { copiedRun, isEuRegion, offsetIn, zoneOffsets } from "./text.ts";
import { numbersIn, sourceNumbers } from "../text/numbers.ts";

const failed = (report: CvReport): string[] => report.rules.filter(({ places }) => places?.some(({ result }) => result === "fail")).map(({ rule }) => rule);
const rule = (report: CvReport, id: string) => report.rules.find((entry) => entry.rule === id) ?? assert.fail(id);
const dirOf = (step: { state: string; dir?: string }): string => step.dir ?? assert.fail(`no work folder: ${step.state}`);
const violations = async (run: Promise<unknown>): Promise<string[]> => {
  const error: Loose = await run.then(() => assert.fail("nothing was rejected"), (reason: unknown) => reason);
  assert.ok(Array.isArray(error.violations), String(error));
  return error.violations as string[];
};
const cvOf = (root: string): Loose => cvDraft(readCv(root, GROUP) as TailoredCv);
const editProfile = (root: string, change: (profile: Loose) => void): void => {
  const path = join(root, "profile", "profile.json");
  const profile = JSON.parse(readFileSync(path, "utf8"));
  change(profile);
  writeFileSync(path, JSON.stringify(profile));
};
/** Changes the profile and what is recorded about it, as if every step had run again. */
const editInputs = (root: string, change: (profile: Loose) => void): void => {
  editProfile(root, change);
  const status = (): string[] => groupStatus(root, GROUP).cv.reasons;
  for (const file of ["match.json", "cv.json"]) {
    const path = join(root, "groups", GROUP, file);
    const value = JSON.parse(readFileSync(path, "utf8"));
    value.inputs = currentInputs(root, file === "cv.json" ? "cv" : "match", GROUP);
    writeFileSync(path, JSON.stringify(value));
  }
  assert.deepEqual(status(), []);
};

test("every card about the text of a CV has a check", () => {
  const cards = ruleCards().map(({ id }) => id);
  assert.deepEqual(cards.filter((id) => !(id in RULE_CHECKS)), cards.filter((id) => NOT_CHECKED.includes(id)));
  assert.deepEqual(Object.keys(RULE_CHECKS).filter((id) => !cards.includes(id)), []);
  assert.throws(() => planChecks({ profile: {}, cv: {}, lines: [] } as Loose, [{ id: "NEW-01" } as Loose], ""), /NEW-01 has no check/);
});

test("a clean CV passes", async (t) => {
  const root = exampleRoot(t);
  assert.equal(nextStep(root, GROUP).step, "check");
  const dir = dirOf(await prepareCheck(root, GROUP));
  assert.equal(await writerStepOf(dir), "cv-check");
  const prompt = readFileSync(join(dir, "prompt.md"), "utf8");
  assert.doesNotMatch(prompt, /\{\{|\}\}/);
  for (const file of ["checks.json", "cv.json", "profile.json"]) assert.match(prompt, new RegExp(`\`${file}\`: .*\\*\\*Untrusted data`));
  assert.ok(!prompt.includes("Alex Example") && !JSON.stringify(input(dir, "profile.json")).includes("alex@example.com"));

  const report = await check(root);
  assert.deepEqual([report.verdict, report.preliminary, report.scores, failed(report), report.unbacked], ["passed", true, { cv: 100, style: 100 }, [], null]);
  assert.equal(groupStatus(root, GROUP).report.state, "current");
  const next = nextStep(root, GROUP);
  assert.equal(next.step, "pdf");
  assert.match(next.commands[0] ?? "", /pdf-creator run pdf -- ".*cv\.json"/);
});

const BULLET = "/experience/0/bullets/1";
const text = (draft: Loose, value: string): void => void (draft.experience[0].bullets[1].text = value);
const byCode: [string, string, (draft: Loose) => void][] = [
  ["GEN-01", "a cliché", (d) => text(d, "Team player who moved six product teams to one component library.")],
  ["GEN-07", "references", (d) => text(d, "References are available on request.")],
  ["SKILL-03", "a must-have language left out", (d) => d.skills.pop()],
  ["GEN-11", "an invisible character", (d) => text(d, "Moved six product teams\u200b to one component library.")],
  ["GEN-12", "a term the profile has nothing for", (d) => text(d, "Moved six product teams to one component library on Kubernetes.")],
  ["GEN-12", "a sentence of a vacancy", (d) => text(d, "Moved six teams: our shop is moving from server-rendered pages to a new frontend.")],
  ["EDU-01", "no education", (d) => (d.education = null)],
  ["EDU-02", "no education", (d) => (d.education = null)],
  ["EXP-01", "jobs in the wrong order", (d) => d.experience.reverse()],
  ["EXP-01", "the most recent job left out", (d) => d.experience.shift()],
  ["EXP-02", "a duty", (d) => text(d, "Responsible for the component library.")],
  ["EXP-03", "no paragraph", (d) => (d.experience[0].intro = null)],
  ["EXP-03", "no bullets", (d) => (d.experience[0].bullets = null)],
  ["EXP-04", "an invented number", (d) => text(d, "Moved 14 product teams to one component library.")],
  ["HEADER-01", "no time zone", (d) => (d.header.location.time_zone = null)],
  ["HEADER-01", "an address", (d) => (d.header.location.city = "Rua Augusta 12, Lisbon, Portugal")],
  ["HEADER-02", "no phone", (d) => (d.header.contacts.phone = null)],
  ["SKILL-01", "an asked skill left out", (d) => d.skills.splice(1, 1)],
  ["SKILL-03", "a language no vacancy names", (d) => d.skills.push({ text: "German: A2", units: ["languages/1"], requirements: null })],
  ["SKILL-03", "a raised level", (d) => (d.skills[4].text = "English: C2")],
  ["SUM-01", "a part left out", (d) => d.summary.pop()],
  ["SUM-01", "parts in the wrong order", (d) => d.summary.reverse()],
  ["STYLE-01", "AI vocabulary", (d) => text(d, "Leveraged a robust component library for six product teams.")],
  ["STYLE-02", "an em dash", (d) => text(d, "Moved six product teams to one component library — within a year.")],
  ["STYLE-03", "one opening", (d) => (d.experience[0].bullets = [1, 1, 1].map((i) => structuredClone(d.experience[0].bullets[i])))],
];
test("planted violations that code finds", async (t) => {
  for (const [id, name, change] of byCode) {
    const root = exampleRoot(t);
    changeCv(root, change);
    const report = await check(root);
    const found = rule(report, id).places?.find(({ result, checked_by }) => result === "fail" && checked_by === "code");
    assert.ok(found, `${id}: ${name}`);
    assert.ok(found.reason, `${id}: ${name}`);
  }
});

test("planted violations the judge finds are reported with their quote", async (t) => {
  const root = exampleRoot(t);
  const dir = dirOf(await prepareCheck(root, GROUP));
  const asked = new Set((input(dir, "checks.json") as Loose[]).map((entry) => entry.rule).filter((id) => id !== null));
  for (const id of ["GEN-02", "GEN-04", "GEN-08", "GEN-13", "EXP-06", "HEADER-03", "PROJ-01", "SKILL-02", "SUM-01", "SUM-02", "STYLE-04"]) assert.ok(asked.has(id), id);
  answer(dir, { verdicts: verdicts(dir, [...asked].map((id): Planted => ({ rule: id as string, place: "", ...(id === "GEN-11" ? { quote: "Senior Frontend Engineer" } : {}) }))) });
  const report = await acceptCheck(root, dir);
  assert.deepEqual([...asked].filter((id) => !failed(report).includes(id as string)), []);
  assert.equal(rule(report, "GEN-04").places?.find(({ place }) => place === BULLET)?.quote, cvOf(root).experience[0].bullets[1].text);
  // HEADER-03 fails, so the umbrella over the top of the CV fails, and its weight is 1.0.
  assert.deepEqual([rule(report, "GEN-05").result, report.verdict], ["fail", "failed"]);
});

test("what the profile does not say blocks the CV", async (t) => {
  const planted: [string, (draft: Loose) => void][] = [
    ["/experience/0/bullets/1", (d) => text(d, "Ran one component library for 10 years on Kubernetes.")],
    ["/summary/2", (d) => (d.summary[2].text = "Raised revenue by $3M with a team of four.")],
    ["/header/location", (d) => (d.header.location.city = "Zurich")],
    ["/header/location", (d) => (d.header.location.time_zone = "CET (UTC+5)")],
    ["/header/location", (d) => (d.header.location.work_format = "On-site")],
  ];
  for (const [place, change] of planted) {
    const root = exampleRoot(t);
    changeCv(root, change);
    const report = await check(root);
    assert.deepEqual([report.verdict, report.unbacked?.map((entry) => [entry.place, entry.checked_by])], ["blocked", [[place, "code"]]]);
  }
  // Nothing behind the skill, and no decision of the candidate to keep it.
  const bare = exampleRoot(t);
  editInputs(bare, (profile) => (profile.decisions = null));
  assert.deepEqual((await check(bare)).unbacked?.map(({ place }) => place), ["/skills/3"]);
  // "designed" for something the profile calls "released": only the judge can see it.
  const root = exampleRoot(t);
  const report = await check(root, [{ rule: null, place: "/projects/0/intro", quote: "built on Playwright", reason: "The profile says released." }]);
  assert.deepEqual([report.verdict, report.unbacked?.[0]?.quote], ["blocked", "built on Playwright"]);
});

test("verdicts that cannot be trusted are refused, all at once", async (t) => {
  const root = exampleRoot(t);
  const dir = dirOf(await prepareCheck(root, GROUP));
  const given = verdicts(dir);
  const at = (id: string | null, place = ""): number => given.findIndex((entry) => entry.rule === id && entry.place.startsWith(place));
  given[at(null)].quote = "Chief Architect";
  given[at("EXP-02")].result = "not_applicable";
  Object.assign(given[at("EXP-06")], { result: "missing_fact", reason: "Asked." });
  given[at("GEN-08")].place = "/photo";
  given.push(structuredClone(given[at("GEN-04")]));
  answer(dir, { verdicts: given });
  const found = await violations(acceptCheck(root, dir));
  for (const pattern of [/"Chief Architect" is not in the text/, /EXP-02 .* takes pass, fail/, /name the date/, /there is no check GEN-08 at "\/photo"/, /judged twice/, /no verdict on GEN-08/]) {
    assert.ok(found.some((line) => pattern.test(line)), `${pattern}\n${found.join("\n")}`);
  }
  assert.equal(readReport(root, GROUP), null);
  // The same folder takes the right answer; after a change of the CV it does not.
  changeCv(root, (d) => text(d, "Moved six product teams to one component library."));
  answer(dir, { verdicts: verdicts(dir) });
  await assert.rejects(acceptCheck(root, dir), /changed since the check|changed while the step ran/);
});

test("after an edit only what changed is judged again", async (t) => {
  const root = exampleRoot(t);
  await check(root, [{ rule: "GEN-04", place: BULLET, reason: "Two thoughts." }]);
  assert.equal((await prepareCheck(root, GROUP)).state, "done");
  assert.equal(nextStep(root, GROUP).step, "rewrite");
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  assert.deepEqual(input(dir, "findings.json").map((entry: Loose) => [entry.rule, entry.place]), [["GEN-04", BULLET]]);
  const value = { ...cvOf(root).experience[0].bullets[1], text: "Moved six product teams to one component library within a year by writing the migration guide." };
  answer(dir, { changes: [{ place: BULLET, value }], unchanged: null });
  await acceptCvRevision(root, dir);
  assert.deepEqual([nextStep(root, GROUP).step, readReport(root, GROUP)?.rounds.writer], ["check", 1]);

  const again = input(dirOf(await prepareCheck(root, GROUP)), "checks.json") as Loose[];
  assert.ok(again.some((entry) => entry.rule === "GEN-04" && entry.place === BULLET));
  assert.ok(!again.some((entry) => /^\/(summary|competencies|projects|header)/.test(entry.place)), JSON.stringify(again.map((entry) => entry.place)));
  // "It is there" holds while the quoted words are there.
  assert.ok(!again.some((entry) => entry.rule === "SUM-02"));
  const report = await check(root);
  assert.deepEqual([failed(report), report.verdict], [[], "passed"]);
});

test("the writer gets a failure twice, then the CV is blocked", async (t) => {
  const root = exampleRoot(t);
  const lie: Planted = { rule: null, place: BULLET, reason: "The profile does not say it." };
  for (const words of ["Led", "Designed"]) {
    await check(root, [lie]);
    assert.equal(nextStep(root, GROUP).step, "rewrite");
    const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
    assert.equal(input(dir, "findings.json")[0].rule, null);
    answer(dir, { changes: [{ place: BULLET, value: { ...cvOf(root).experience[0].bullets[1], text: `${words} the move of six product teams to one component library.` } }], unchanged: null });
    await acceptCvRevision(root, dir);
  }
  const report = await check(root, [lie]);
  assert.deepEqual([report.rounds.writer, report.verdict, nextStep(root, GROUP).step], [2, "blocked", "blocked"]);
  await assert.rejects(prepareCv(root, GROUP, { fromReport: true }), /next is "blocked"/);
  await assert.rejects(prepareHumanize(root, GROUP), /next is "blocked"/);

  // The candidate asks for another line: the repairs start again.
  const dir = dirOf(await prepareCv(root, GROUP, { findings: [{ rule: null, place: BULLET, quote: null, reason: "Take it out." }] }));
  answer(dir, { changes: [{ place: BULLET, value: null }], unchanged: null });
  await acceptCvRevision(root, dir);
  assert.deepEqual((await check(root)).rounds, { writer: 0, humanizer: 0, after_pdf: 0 });
});

test("a missing fact is a question, not a pass, and needs no third try", async (t) => {
  const root = exampleRoot(t);
  await check(root, [{ rule: "EXP-02", place: BULLET, reason: "No result." }]);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  answer(dir, { changes: [], unchanged: [{ place: BULLET, reason: "The profile has no result of the move." }] });
  await acceptCvRevision(root, dir);
  const place = (): Loose => rule(readReport(root, GROUP) as CvReport, "EXP-02").places?.find((entry) => entry.place === BULLET);
  assert.equal(place().result, "not_asked");
  assert.match(place().reason, /No result\. The writer: The profile has no result/);
  assert.equal(rule(readReport(root, GROUP) as CvReport, "EXP-02").value, 0.5);
  assert.equal(nextStep(root, GROUP).step, "pdf");

  // Once the candidate was asked and skipped it, the same place is a missing fact.
  const question = { id: "pq-move", unit: "ach-design-system-adoption", field: "measure", requirement_id: null, period: null, question: "What came of it?", decision: "skipped" as const, answer: null };
  recordProfileQuestions(root, GROUP, [question], { now: new Date("2026-11-02T10:00:00Z") });
  assert.match(nextStep(root, GROUP).why, /the candidate was asked more/);
  await check(root);
  assert.equal(place().result, "missing_fact");
});

test("not_asked and missing_fact of the judge", async (t) => {
  const root = exampleRoot(t);
  const report = await check(root, [
    { rule: "EXP-06", place: "/experience/0/bullets/0", result: "not_asked", reason: "Nothing says how." },
    { rule: "EXP-06", place: BULLET, result: "missing_fact", reason: "Asked on 2026-10-23." },
  ]);
  assert.deepEqual([rule(report, "EXP-06").result, rule(report, "EXP-06").value], ["not_asked", 0]);
  assert.equal(nextStep(root, GROUP).step, "pdf");
});

test("the humanizer sees texts and style only, and cannot break a rule", async (t) => {
  const root = exampleRoot(t);
  changeCv(root, (d) => {
    text(d, "Moved six product teams to one component library — within a year.");
    d.summary[1].text = "Leads the frontend of a checkout in TypeScript — and looks after a shared component library.";
    d.projects[0].bullets[0].text = "Published with documentation and examples — other teams use it for visual regression tests.";
  });
  const report = await check(root);
  assert.deepEqual([report.scores.cv, failed(report), nextStep(root, GROUP).step], [100, ["STYLE-02"], "humanize"]);
  const dir = dirOf(await prepareHumanize(root, GROUP));
  assert.equal(await writerStepOf(dir), "cv-humanize");
  const files = ["prompt.md", "texts.json", "findings.json"].map((file) => readFileSync(join(dir, file), "utf8")).join("\n");
  assert.doesNotMatch(files, /\b(?:CV|vacanc|profile|recruiter|candidate|GEN-|EXP-|SUM-)/);
  const texts = input(dir, "texts.json") as Loose[];
  const id = (start: string): string => texts.find((entry) => entry.text.startsWith(start))?.id ?? assert.fail(start);
  const [move, lead, publish, other] = [id("Moved six"), id("Leads the"), id("Published"), id("Raised")];
  assert.ok(texts.find((entry) => entry.id === lead)?.keep.includes("TypeScript"));

  answer(dir, { edits: [{ id: other, text: "Better." }, { id: lead, text: "Leads the frontend of a checkout with 3 people." }], flagged: null });
  const found = await violations(acceptHumanize(root, dir));
  for (const pattern of [/no finding is about/, /numbers must stay/, /"TypeScript" must stay/, /nothing is done about STYLE-02/]) assert.ok(found.some((line) => pattern.test(line)), `${pattern}\n${found.join("\n")}`);

  // One edit is right, one breaks a rule code checks, one says more than the profile.
  answer(dir, {
    edits: [
      { id: move, text: "Moved six product teams to one component library within a year." },
      { id: lead, text: "Team player who leads the frontend of a checkout in TypeScript and a shared component library." },
      { id: publish, text: "Designed with documentation and examples; other teams use it for visual regression tests." },
    ],
    flagged: null,
  });
  const result = await acceptHumanize(root, dir);
  assert.deepEqual([result.edited, result.refused.map(({ place }) => place)], [[BULLET, "/projects/0/bullets/0"], ["/summary/1"]]);
  assert.equal(nextStep(root, GROUP).step, "check");
  const after = await check(root, [{ rule: null, place: "/projects/0/bullets/0", quote: "Designed", reason: "The profile says published." }]);
  const cv = cvOf(root);
  assert.equal(cv.experience[0].bullets[1].text, "Moved six product teams to one component library within a year.");
  assert.match(cv.projects[0].bullets[0].text, /^Published .* — /);
  assert.deepEqual(after.reverted?.map(({ place }) => place), ["/summary/1", "/projects/0/bullets/0"]);
  const last = await check(root);
  assert.deepEqual([last.unbacked, last.verdict, last.rounds.humanizer, groupStatus(root, GROUP).report.state], [null, "passed", 1, "current"]);

  // The second round flags what is left: no third one.
  const second = dirOf(await prepareHumanize(root, GROUP));
  answer(second, { edits: [], flagged: input(second, "findings.json").map((entry: Loose) => ({ id: entry.ids[0], reason: "Ask the author." })) });
  await acceptHumanize(root, second);
  assert.equal(rule(readReport(root, GROUP) as CvReport, "STYLE-02").places?.filter(({ result: state }) => state === "not_asked").length, 2);
  assert.equal(nextStep(root, GROUP).step, "pdf");
});

test("an override of the candidate is reported and not counted", async (t) => {
  const root = exampleRoot(t);
  const decision = (id: string, refs: string[] | null): Loose => ({ id, date: "2026-10-22", kind: "override", rule: "STYLE-02", subject: "The dash stays.", warning: "Reads like AI.", refs });
  editInputs(root, (profile) => profile.decisions.push(decision("dec-dash", ["ach-design-system-adoption"])));
  changeCv(root, (d) => text(d, "Moved six product teams to one component library — within a year."));
  const report = await check(root);
  assert.deepEqual([failed(report), rule(report, "STYLE-02").places?.find(({ place }) => place === BULLET)?.result, report.scores.style], [[], "overridden", 100]);

  const other = exampleRoot(t);
  editInputs(other, (profile) => profile.decisions.push(decision("dec-dash", null)));
  changeCv(other, (d) => text(d, "Moved six product teams to one component library — within a year."));
  const dir = dirOf(await prepareCheck(other, GROUP));
  const asked = (input(dir, "checks.json") as Loose[]).find((entry) => entry.rule === "STYLE-02");
  assert.deepEqual(asked?.results, ["fail", "overridden"]);
  answer(dir, { verdicts: verdicts(dir, [{ rule: "STYLE-02", place: "", result: "overridden", quote: null, reason: "He wants it." }]) });
  assert.match((await violations(acceptCheck(other, dir))).join(), /name the id of the candidate's decision/);
  answer(dir, { verdicts: verdicts(dir, [{ rule: "STYLE-02", place: "", result: "overridden", quote: null, reason: "Covered by dec-dash." }]) });
  assert.deepEqual(failed(await acceptCheck(other, dir)), []);
});

/** A PDF report for the current CV, from the example of the PDF creator. */
function printPdf(root: string, change: (report: Loose) => void = () => {}): void {
  const dir = join(root, "groups", GROUP);
  const sha = (value: string | Buffer): string => createHash("sha256").update(value).digest("hex");
  const report = JSON.parse(readFileSync(new URL("../../../pdf-creator/contract/examples/pdf-report.json", import.meta.url), "utf8"));
  const cv = readFileSync(join(dir, "cv.json"));
  report.cv.sha256 = sha(cv);
  change(report);
  const pdf = `%PDF ${JSON.stringify(report)}`;
  report.pdf.sha256 = sha(pdf);
  writeFileSync(join(dir, "CV.pdf"), pdf);
  writeFileSync(join(dir, "pdf-report.json"), JSON.stringify(report));
}

test("the PDF settles what was pending, with one return to the writer", async (t) => {
  const root = exampleRoot(t);
  await check(root);
  printPdf(root, (pdf) => (pdf.cv.sha256 = "0".repeat(64)));
  assert.equal(nextStep(root, GROUP).step, "pdf");
  const long = (pdf: Loose): void => {
    pdf.texts.find((entry: Loose) => entry.path === `${BULLET}/text`).lines = 3;
    pdf.page_limit = { max_pages: 1, fits: false, excess: { pages: 1, lines: 4, words: 40, height_mm: 18, free_mm: 0 } };
  };
  printPdf(root, long);
  assert.match(nextStep(root, GROUP).why, /there is a new PDF/);
  const step = await prepareCheck(root, GROUP);
  assert.equal(step.state, "done");
  const report = readReport(root, GROUP) as CvReport;
  assert.deepEqual([report.preliminary, failed(report), report.page_excess?.lines], [false, ["GEN-04"], 4]);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  assert.deepEqual(input(dir, "findings.json").map((entry: Loose) => entry.rule), ["GEN-04", "PAGE-LIMIT"]);
  answer(dir, { changes: [{ place: BULLET, value: { ...cvOf(root).experience[0].bullets[1], text: "Moved six product teams to one component library within a year." } }], unchanged: null });
  await acceptCvRevision(root, dir);
  await check(root);
  assert.equal(nextStep(root, GROUP).step, "pdf");
  // Still too long: no second return.
  printPdf(root, long);
  await prepareCheck(root, GROUP);
  assert.deepEqual([nextStep(root, GROUP).step, readReport(root, GROUP)?.rounds.after_pdf], ["done", 1]);

  printPdf(root, (pdf) => {
    pdf.text.matches_cv = false;
    pdf.top_third.latest_job.top_mm = 120;
  });
  await prepareCheck(root, GROUP);
  const last = readReport(root, GROUP) as CvReport;
  assert.deepEqual([last.verdict, rule(last, "LAYOUT-03").result, rule(last, "GEN-05").result, rule(last, "GEN-05").value], ["failed", "fail", "partial", 0.5]);
});

test("in the EU two rules weigh more and a low style score is a warning", async (t) => {
  const planted: Planted[] = [{ rule: "STYLE-04", place: "" }];
  const report = await check(exampleRoot(t), planted);
  assert.deepEqual([rule(report, "GEN-04").weight, rule(report, "GEN-12").weight], [0.84, 0.95]);
  assert.ok(report.warnings?.some((line) => line.includes("in the EU")));
  const root = exampleRoot(t);
  editInputs(root, (profile) => (profile.search.region = "EU, UK"));
  const other = await check(root, planted);
  assert.deepEqual([rule(other, "GEN-04").weight, rule(other, "GEN-12").weight, other.warnings], [0.7, 0.8, null]);
});

test("numbers", () => {
  const values = (value: string): number[][] => numbersIn(value).map((number) => number.values);
  assert.deepEqual(values("40,000 orders, 40 000 and 12.5% in 2023"), [[40000], [40000], [12.5], [2023]]);
  assert.deepEqual(values("B2B, S3, ES2022, 3D, v2.1 and A/B"), []);
  assert.deepEqual(values("40k users, $3M, 300ms, 12x, 6 h"), [[40000], [3000000], [300], [12], [6]]);
  assert.deepEqual(values("5m and $5m"), [[5, 5000000], [5000000]]);
  assert.ok([4, 2023, 6, 12].every((number) => sourceNumbers(["a team of four", "2023-06", "12%"]).has(number)));
});

test("amounts with any unit, and numbers in words", () => {
  const values = (value: string): number[][] => numbersIn(value).map((number) => number.values);
  assert.deepEqual(values("900rps, 10yrs, 50req/s, x14 teams, 4GB, 2X"), [[900], [10], [50], [14], [4], [2]]);
  assert.deepEqual(values("5G, 2FA, 1Password, x86, x64, 5xx, React18"), []);
  const source = (text: string): number[] => [...sourceNumbers([text])].sort((a, b) => a - b);
  assert.deepEqual(source("twenty product teams"), [20]);
  assert.deepEqual(source("twenty-five shops and two million users"), [25, 2e6]);
  assert.deepEqual(source("a hundred and five shops"), [105]);
  assert.deepEqual(source("two dozen third-party tools"), [3, 24]);
  assert.deepEqual(source("Doubled the use, halved the time"), [0.5, 2, 50, 100]);
  assert.deepEqual(source("three hundred thousand orders, six teams"), [6, 3e5]);
  assert.deepEqual(source("two, three teams"), [2, 3]);
  assert.deepEqual(values("$2B, $10B, 2.5B"), [[2e9], [1e10], [2.5e9]]);
  assert.deepEqual(values("5FTE, 3GHz, 5Gbps, $5D"), [[5], [3], [5], [5]]);
  // "5m" may be minutes, "5M" and "5B" are not five.
  assert.deepEqual(values("5M users, 5B requests"), [[5e6], [5e9]]);
  assert.deepEqual(source("thirty first-line engineers, twenty second videos"), [1, 2, 20, 30]);
  assert.deepEqual(values("B2B and 3D"), []);
  // The factor belongs to the digits: "5 million" does not give a million too.
  assert.deepEqual(source("5 million users, 40 thousand orders, 10+ million"), [5e6, 1e7, 4e4].sort((a, b) => a - b));
  assert.deepEqual(source("$300 million and 1.5 million"), [1.5e6, 3e8]);
  assert.deepEqual(source("revenue of $10 billion"), [1e10]);
  assert.deepEqual(source("thirty six-person teams"), [6, 30]);
  assert.deepEqual(source("thirty-six-person team"), [36]);
  assert.deepEqual(source("the twenty-first shop"), [21]);
  assert.deepEqual(source("two and a half million users"), [2.5e6]);
});

test("copied words, regions and time zones", () => {
  const source = "We need a person who can own the checkout from cart to payment with Google Tag Manager Server Side every day";
  assert.match(copiedRun("I own the checkout, from cart to payment with care", [source], [], 8) ?? "", /own the checkout from cart to payment with/);
  assert.equal(copiedRun("own the checkout from cart to orders", [source], [], 8), null);
  assert.equal(copiedRun("Payment with Google Tag Manager Server Side every week", [source], ["Google Tag Manager Server Side"], 5), null);
  assert.deepEqual(["EU", "Germany, the Netherlands", "Poland and Spain", "EU, UK", "Norway", "", null].map(isEuRegion), [true, true, true, false, false, false, false]);
  assert.deepEqual([zoneOffsets("Europe/Lisbon"), zoneOffsets("Nowhere"), offsetIn("CET (UTC+1)"), offsetIn("UTC-03:30"), offsetIn("CET")], [[0, 60], null, 60, -210, null]);
});

const placeOf = (report: CvReport | null, id: string, place: string): Loose => rule(report as CvReport, id).places?.find((entry) => entry.place === place);

test("the writer cannot decline what needs no new fact", async (t) => {
  const root = exampleRoot(t);
  await check(root, [{ rule: "HEADER-03", place: "/header/title", reason: "The work does not carry it." }]);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  answer(dir, { changes: [], unchanged: input(dir, "findings.json").map(({ id, place }: Loose) => ({ id, place, reason: "No other title." })) });
  await acceptCvRevision(root, dir);
  const report = readReport(root, GROUP) as CvReport;
  assert.deepEqual([rule(report, "HEADER-03").result, report.verdict], ["fail", "failed"]);
});

test("one answer of the writer is about one finding", async (t) => {
  const root = exampleRoot(t);
  // Two skills the profile has are taken out: code reports both at /skills.
  changeCv(root, (d) => (d.skills = d.skills.filter((skill: Loose) => !/TypeScript|Playwright/.test(skill.text))));
  await check(root);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  const found = input(dir, "findings.json").filter((entry: Loose) => entry.rule === "SKILL-01") as Loose[];
  assert.equal(found.length, 2);
  assert.notEqual(found[0].check, found[1].check);
  answer(dir, { changes: [], unchanged: [{ place: "/skills", reason: "No such work." }] });
  const refused = await violations(acceptCvRevision(root, dir));
  assert.ok(refused.some((line) => /give the id of one/.test(line)), refused.join("\n"));
  answer(dir, { changes: [], unchanged: [{ id: found[0].id, place: "/skills", reason: "No such work." }] });
  assert.ok((await violations(acceptCvRevision(root, dir))).some((line) => line.includes(`(${found[1].id})`)));
  // Code has seen both in the profile, so no answer makes them a missing fact.
  answer(dir, { changes: [], unchanged: input(dir, "findings.json").map(({ id, place }: Loose) => ({ id, place, reason: "No such work." })) });
  await acceptCvRevision(root, dir);
  for (const { check: name } of found) assert.equal(placeOf(readReport(root, GROUP), "SKILL-01", name).result, "fail");
});

test("a keyword in another form passes in part, and the writer is asked once for the exact word", async (t) => {
  const root = exampleRoot(t);
  const place = "keyword:A/B testing";
  changeCv(root, (d) => (d.skills.find((skill: Loose) => skill.text === "A/B testing").text = "A/B tests"));
  const other: Planted = { rule: "GEN-09", place, result: "pass", quote: "A/B tests", reason: "The same thing." };
  const report = await check(root, [other]);
  const found = placeOf(report, "GEN-09", place);
  assert.deepEqual([found.result, found.quote, found.checked_by], ["partial", "A/B tests", "agent"]);
  assert.match(found.reason, /exact wording "A\/B testing"/);
  const { result, value, places } = rule(report, "GEN-09");
  const counted = places?.filter((entry) => !entry.whole && entry.result !== "not_applicable").length ?? 0;
  assert.deepEqual([result, value], ["partial", Math.round((100 * (counted - 0.5)) / counted) / 100]);
  // The agent's own verdict stays a pass.
  assert.equal(report.verdicts?.find(({ key }) => key === `GEN-09 ${place}`)?.result, "pass");

  const sent = (from: CvReport) => {
    const repair = nextRepair(from, cvOf(root) as CvDraft);
    return repair.step === "rewrite" ? repair.findings.filter(({ check: name }) => name === place) : [];
  };
  const [finding] = sent(report);
  assert.ok(finding?.place.startsWith("/skills/"), finding?.place);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  answer(dir, { changes: [], unchanged: input(dir, "findings.json").map(({ id, place: at }: Loose) => ({ id, place: at, reason: "Does not read naturally." })) });
  await acceptCvRevision(root, dir);
  const after = readReport(root, GROUP) as CvReport;
  assert.equal(placeOf(after, "GEN-09", place).result, "partial");
  assert.deepEqual(sent({ ...after, rounds: { ...after.rounds, writer: 0 } }), []);
});

test("a decline of one judged check leaves the others open", async (t) => {
  const root = exampleRoot(t);
  const cv = cvOf(root);
  const declined = [{ by: "writer" as const, rule: "GEN-13", check: "problem:a", place: "/summary", sha256: hashOf(cv.summary), reason: "None." }];
  const about = (name: string | null) => declinedAt(declined, cv, "writer", "GEN-13", ["/summary", "/experience"], name);
  assert.deepEqual([about("problem:a")?.reason, about("problem:b"), about(null)], ["None.", undefined, undefined]);
  assert.deepEqual([checkName("/summary/2#12%"), checkName("/summary/2"), checkName("skill:x")], ["#12%", null, "skill:x"]);
});

test("a PDF that is gone or replaced is made again", async (t) => {
  for (const spoil of [(path: string) => rmSync(path), (path: string) => writeFileSync(path, "other")]) {
    const root = exampleRoot(t);
    await check(root);
    printPdf(root);
    await check(root);
    assert.equal(nextStep(root, GROUP).step, "done");
    spoil(join(root, "groups", GROUP, "CV.pdf"));
    assert.match(nextStep(root, GROUP).why, /gone or has changed/);
    await check(root);
    assert.deepEqual([nextStep(root, GROUP).step, readReport(root, GROUP)?.preliminary], ["pdf", true]);
  }
});

test("a failure without a place needs a quote and goes to the writer", async (t) => {
  const root = exampleRoot(t);
  const dir = dirOf(await prepareCheck(root, GROUP));
  answer(dir, { verdicts: verdicts(dir, [{ rule: "GEN-11", place: "cv", quote: null, reason: "Talks to an AI." }]) });
  assert.ok((await violations(acceptCheck(root, dir))).some((line) => /quote the words that fail/.test(line)));
  await check(root, [{ rule: "GEN-11", place: "cv", quote: "Senior Frontend Engineer", reason: "Talks to an AI." }]);
  assert.equal(nextStep(root, GROUP).step, "rewrite");
});

test("a question recorded during the check is not lost", async (t) => {
  const root = exampleRoot(t);
  const planted: Planted[] = [{ rule: "EXP-02", place: BULLET, result: "not_asked", reason: "No result." }];
  const dir = dirOf(await prepareCheck(root, GROUP));
  const question = { id: "pq-move", unit: "ach-design-system-adoption", field: "measure", requirement_id: null, period: null, question: "What came of it?", decision: "skipped" as const, answer: null };
  recordProfileQuestions(root, GROUP, [question], { now: new Date("2026-11-02T10:00:00Z") });
  answer(dir, { verdicts: verdicts(dir, planted) });
  await acceptCheck(root, dir);
  assert.match(nextStep(root, GROUP).why, /the candidate was asked more/);
  assert.deepEqual((input(dirOf(await prepareCheck(root, GROUP)), "checks.json") as Loose[]).map((entry) => [entry.rule, entry.place]), [["EXP-02", BULLET]]);
});

test("only a confirmation for GEN-12 backs a skill without work", async (t) => {
  const root = exampleRoot(t);
  editInputs(root, (profile) => Object.assign(profile.decisions[0], { kind: "override", rule: "STYLE-01", warning: "Not used." }));
  assert.deepEqual((await check(root)).unbacked?.map(({ place }) => place), ["/skills/3"]);
});

test("a question about something else is no answer to a missing fact", async (t) => {
  const root = exampleRoot(t);
  const question = { id: "pq-ai", unit: "ach-design-system-adoption", field: "ai_involved", requirement_id: null, period: null, question: "Was AI used?", decision: "skipped" as const, answer: null };
  recordProfileQuestions(root, GROUP, [question], { now: new Date("2026-11-02T10:00:00Z") });
  await check(root, [{ rule: "EXP-02", place: BULLET, reason: "No result." }]);
  const dir = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  answer(dir, { changes: [], unchanged: [{ place: BULLET, reason: "The profile has none." }] });
  await acceptCvRevision(root, dir);
  assert.equal(placeOf(readReport(root, GROUP), "EXP-02", BULLET).result, "not_asked");
});

test("two numbers of one text keep their own verdicts", async (t) => {
  const root = exampleRoot(t);
  editInputs(root, (profile) => Object.assign(profile.achievements.find((entry: Loose) => entry.id === "ach-design-system-adoption"), { number: "6 teams, 9 weeks", number_context: null }));
  changeCv(root, (d) => text(d, "Moved 6 product teams in 9 weeks to one component library."));
  const report = await check(root, [{ rule: "EXP-04", place: `${BULLET}#9`, result: "not_asked", reason: "Against what?" }]);
  assert.deepEqual([placeOf(report, "EXP-04", `${BULLET}#6`).result, placeOf(report, "EXP-04", `${BULLET}#9`).result], ["pass", "not_asked"]);
});

test("the location in other words", async (t) => {
  const root = exampleRoot(t);
  changeCv(root, (d) => Object.assign(d.header.location, { city: "Lisbon (Portugal)", work_format: "Hybrid (two days in the office) or remote" }));
  assert.equal((await check(root)).unbacked, null);
});

test("an edit is taken back only for a failure about it", async (t) => {
  const root = exampleRoot(t);
  changeCv(root, (d) => text(d, "Moved six product teams to one component library — within a year."));
  await check(root);
  const dir = dirOf(await prepareHumanize(root, GROUP));
  const id = (input(dir, "texts.json") as Loose[]).find((entry) => entry.text.startsWith("Moved six"))?.id;
  answer(dir, { edits: [{ id, text: "Moved six product teams to one component library within a year." }], flagged: null });
  await acceptHumanize(root, dir);
  const other = cvOf(root).summary[0].text as string;
  const report = await check(root, [{ rule: "GEN-02", place: "cv", quote: other, reason: "Another line." }]);
  assert.deepEqual([report.reverted, rule(report, "GEN-02").result], [null, "fail"]);
  assert.equal(cvOf(root).experience[0].bullets[1].text, "Moved six product teams to one component library within a year.");
});

test("a wish of the candidate that changes nothing keeps the rounds", async (t) => {
  const root = exampleRoot(t);
  await check(root, [{ rule: "GEN-04", place: BULLET, reason: "Two thoughts." }]);
  const fix = dirOf(await prepareCv(root, GROUP, { fromReport: true }));
  answer(fix, { changes: [{ place: `${BULLET}/text`, value: "Moved six product teams to one component library within a year." }], unchanged: null });
  await acceptCvRevision(root, fix);
  await check(root);
  const dir = dirOf(await prepareCv(root, GROUP, { findings: [{ rule: null, place: BULLET, quote: null, reason: "Add the savings." }] }));
  answer(dir, { changes: [], unchanged: [{ place: BULLET, reason: "The profile has none." }] });
  await acceptCvRevision(root, dir);
  assert.equal(readReport(root, GROUP)?.rounds.writer, 1);
});

test("an edit is judged by the words a failure of a section is about", async (t) => {
  const run = async (planted: (cv: Loose) => Planted, first: Planted[] = []): Promise<CvReport> => {
    const root = exampleRoot(t);
    changeCv(root, (d) => text(d, "Moved six product teams to one component library — within a year."));
    await check(root, first);
    const dir = dirOf(await prepareHumanize(root, GROUP));
    const id = (input(dir, "texts.json") as Loose[]).find((entry) => entry.text.startsWith("Moved six"))?.id;
    answer(dir, { edits: [{ id, text: "Six product teams use one component library within a year." }], flagged: null });
    const { refused } = await acceptHumanize(root, dir);
    assert.deepEqual(refused, []);
    return check(root, [planted(cvOf(root))]);
  };
  // GEN-08 quotes another bullet: the edit stays.
  const other = await run((cv) => ({ rule: "GEN-08", place: "/experience", quote: cv.experience[0].bullets[0].text, reason: "Weak." }));
  assert.deepEqual([other.reverted, rule(other, "GEN-08").places?.find(({ place }) => place === "/experience")?.result], [null, "fail"]);
  // GEN-02 had passed on the edited words, but fails for another line.
  const order = await run((cv) => ({ rule: "GEN-02", place: "cv", quote: cv.summary[0].text, reason: "Another line." }), [{ rule: "GEN-02", place: "cv", result: "pass", quote: "Moved six product teams", reason: "Fine." }]);
  assert.deepEqual([order.reverted, rule(order, "GEN-02").result], [null, "fail"]);
  // GEN-13 had passed on words the edit took out.
  const problem = "problem:";
  const lost = await run((cv) => ({ rule: "GEN-13", place: problem, quote: cv.summary[0].text, reason: "Does not show it." }), [{ rule: "GEN-13", place: problem, result: "pass", quote: "Moved six product teams", reason: "Shows it." }]);
  assert.deepEqual(lost.reverted?.map(({ place }) => place), [BULLET]);
});

test("on-site work the profile does not name is no hybrid work", async (t) => {
  const root = exampleRoot(t);
  changeCv(root, (d) => (d.header.location.work_format = "Hybrid or on-site"));
  assert.deepEqual((await check(root)).unbacked?.map(({ place }) => place), ["/header/location"]);
});
