// The words of the ranking on the page: an estimate never sounds like a judgement, and nothing says "you cannot".
// Cases: labels and reasons of rows, also uncertain, outdated and without a profile; an opened vacancy; the button and the
// progress of the reading, which always ends; which rankings look the same; the market map.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_WORDS, SILENT_MS, fitDetails, isSameFor, marketNotes, marketRows, readingWords, rowWords, stateText } from "./public/rank-view.js";
import type { AssessmentView, EstimateView, RankedView, RankingView } from "./rank/index.ts";

const estimate = (change: Partial<EstimateView> = {}): EstimateView => ({
  in_common: "good", has_own_skills: true, missing_in_title: null, lowered_by: null, title: "wanted", missing: ["Kafka"],
  covered: [{ name: "React", state: "backed", through: null }, { name: "SQL", state: "implied", through: ["PostgreSQL"] }],
  country: { suits: "yes", asked: ["PT"] }, work_format: null, language: { suits: "yes", asked: "en", level: "C1" }, years: { asked: null, own: 7 }, ...change,
});
const assessment = (change: Partial<AssessmentView> = {}): AssessmentView => ({ fit: "good", reason: "Leads React work.", covered: null, missing: null, restrictions: null, assessed_at: "2026-12-27T10:00:00.000Z", outdated: null, ...change });
const ranked = (id: string, change: Partial<RankedView> = {}): RankedView => ({ id, band: "good", estimate: estimate(), assessment: null, ...change });
const row = (change: Partial<EstimateView>) => rowWords(ranked("a", { estimate: estimate(change) }));

test("an estimate gives its facts", () => {
  assert.deepEqual(row({}), { label: "Many skills in common", tone: "good", kind: "Estimate", reason: "In common: React and SQL." });
  assert.equal(row({ in_common: "poor", covered: null, missing: ["Java", "Spring", "Kafka", "Redis", "Go"] })?.reason, "Your profile names none of Java, Spring, Kafka and 2 more.");
  const lower = row({ lowered_by: ["country", "language", "years"], country: { suits: "no", asked: ["US"] }, language: { suits: "no", asked: "de", level: "A2" }, years: { asked: { min: 12, max: null }, own: 7 } });
  assert.deepEqual([lower?.label, lower?.tone], ["Many skills in common", ""]);
  assert.match(lower!.reason, /because the country is United States, the text is in German \(your level is A2\) and it asks for 12\+ years \(your profile has 7\)\.$/);
  assert.match(row({ lowered_by: ["title"], title: "other" })!.reason, /another kind of work/);
  assert.match(row({ lowered_by: ["title_skill"], missing_in_title: ["Java"] })!.reason, /does not name Java, which is in the title/);
  assert.deepEqual([row({ in_common: null, covered: null })?.label, row({ in_common: null, covered: null })?.reason], ["Hard to tell", "The text names few skills, so this is only a guess."]);
  assert.match(row({ in_common: null, has_own_skills: false })!.reason, /names no skills yet/);
});

test("a reading says who judged, and when it is out of date", () => {
  const read = (change: Partial<AssessmentView>) => rowWords(ranked("a", { assessment: assessment(change) }));
  assert.deepEqual(read({}), { label: "Good fit", tone: "good", kind: "Read by Claude", reason: "Leads React work." });
  assert.deepEqual([read({ fit: "possible" })?.label, read({ fit: "poor" })?.label], ["Possible", "Poor fit"]);
  assert.deepEqual([read({ outdated: { vacancy: false, candidate: true } })?.kind, read({ outdated: { vacancy: true, candidate: true } })?.kind], ["Read by Claude before your profile changed", "Read by Claude before the vacancy and your profile changed"]);
  assert.equal(rowWords(ranked("a", { band: null, estimate: null, assessment: assessment() })), null, "nothing to compare with");
  assert.equal(rowWords(undefined), null);
});

test("an opened vacancy", () => {
  const code = fitDetails(ranked("a", { estimate: estimate({ country: { suits: "unknown", asked: ["PT"] } }) }))!;
  assert.match(code.note, /estimate.*Claude has not read/);
  assert.deepEqual([code.covered, code.missing], [["React", "SQL (follows from PostgreSQL)"], ["Kafka"]]);
  assert.deepEqual(code.conditions.map(({ answer }) => answer), ["check", "check"]);
  assert.match(code.conditions.at(-1)!.text, /Whether you may work/);
  const quote = "<b>valid work permit</b>";
  const read = fitDetails(ranked("a", {
    assessment: assessment({ covered: [{ requirement: "React", shown_by: ["Checkout"] }, { requirement: "Tests", shown_by: [] }], restrictions: [{ kind: "language", text: "English", quote: "English", stops: "no" }, { kind: "right_to_work", text: "Work permit", quote, stops: "unknown" }, { kind: "country", text: "Live in Germany", quote: "in Berlin", stops: "yes" }] }),
  }))!;
  assert.deepEqual([read.covered, read.conditions.map(({ answer, text }) => `${ANSWER_WORDS[answer][0]}: ${text}`)], [["React (Checkout)", "Tests"], ["Does not fit your profile: Live in Germany", "Check this: Work permit", "Fits your profile: English"]]);
  assert.equal(read.conditions[1]!.quote, quote);
});

const market = { vacancies: 12, without_skills: 1, skills: null };
const ranking = (change: Partial<RankingView> = {}): RankingView => ({ profile: "ready", problem: null, vacancies: [ranked("a"), ranked("b")], to_read: 2, poor_left_out: 0, market, ...change });

test("the reading is offered, followed, and always ends", () => {
  const since = "2026-12-27T09:00:00.000Z";
  const at = (ms: number): Date => new Date(Date.parse(since) + ms);
  const idle = readingWords(ranking({ to_read: 20 }), null, at(0));
  assert.deepEqual([idle.button, idle.isFollowing], ["Read the best 20 with Claude Code", false]);
  assert.match(idle.note, /opens in its own window and uses your Claude subscription.* 20 vacancies/);
  const follow = { since, wanted: 2 };
  assert.match(readingWords(ranking(), follow, at(1000)).status, /0 of 2 read/);
  const one = ranking({ to_read: 1, vacancies: [ranked("a", { assessment: assessment({ assessed_at: at(5 * 60_000).toISOString() }) }), ranked("b")] });
  assert.deepEqual([readingWords(one, follow, at(SILENT_MS + 1000)).isFollowing, readingWords(one, follow, at(SILENT_MS + 1000)).button], [true, null], "a result starts the waiting anew");
  const silent = readingWords(one, follow, at(SILENT_MS + 6 * 60_000));
  assert.deepEqual([silent.isFollowing, silent.button], [false, "Read 1 vacancy with Claude Code"]);
  assert.match(silent.status, /No new result for 10 minutes, 1 of 2 read/);
  const done = readingWords(ranking({ to_read: 0, vacancies: one.vacancies.slice(0, 1) }), follow, at(1000));
  assert.deepEqual([done.isFollowing, done.isDone, done.button], [false, true, null]);
  for (const profile of ["missing", "broken"] as const) assert.deepEqual([readingWords(ranking({ profile }), follow, at(0)).button, readingWords(ranking({ profile }), follow, at(0)).isFollowing], [null, false]);
  assert.match(readingWords(ranking({ to_read: 0, poor_left_out: 3 }), null, at(0)).note, /except 3 vacancies/);
});

test("two rankings look the same when the known vacancies do", () => {
  const known = new Set(["a", "b"]);
  const before = ranking();
  assert.ok(isSameFor(before, ranking({ vacancies: [ranked("a"), ranked("c"), ranked("b")], market: { ...market, vacancies: 13 } }), known));
  assert.ok(!isSameFor(before, ranking({ vacancies: [ranked("b"), ranked("a")] }), known));
  assert.ok(!isSameFor(before, ranking({ vacancies: [ranked("a", { assessment: assessment() }), ranked("b")] }), known));
  assert.ok(!isSameFor(null, before, known));
});

test("the market map", () => {
  const skill = (name: string, is_general = false) => ({ name, vacancies: 5, state: "not_in_profile" as const, through: null, is_general });
  const skills = [skill("Git", true), ...Array.from({ length: 22 }, (_, i) => skill(`Skill ${i}`))];
  const top = marketRows({ ...market, skills }, false);
  assert.deepEqual([top.skills.length, top.general.length, top.more], [20, 0, 3]);
  const all = marketRows({ ...market, skills }, true);
  assert.deepEqual([all.skills.length, all.general.map(({ name }) => name)], [22, ["Git"]]);
  assert.match(marketNotes({ ...market, vacancies: 6 }), /only 6 vacancies, so these numbers mean little/);
  assert.doesNotMatch(marketNotes(market), /mean little/);
  assert.deepEqual((["backed", "named", "not_in_profile", null] as const).map((state) => stateText({ state, through: null })), ["In your profile", "In your profile, without work that shows it", "Not in your profile", ""]);
});
