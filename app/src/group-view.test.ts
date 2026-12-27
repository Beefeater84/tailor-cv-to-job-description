// The next step of a group in the words of the page: no ids, file names or states of the program.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { GroupView } from "../../tailor-cv/src/groups/index.ts";
import { analysisWords, changedWords, nextWords } from "./public/group-view.js";

type Next = NonNullable<GroupView["next"]>;
const vacancy = (analysis: GroupView["vacancies"][number]["analysis"]) => ({ id: "acorn-engineer-508ee7d2de", title: null, company: null, url: null, fetched_at: null, error: null, analysis });
const said = (step: Next["step"], why = "", change: Partial<GroupView> = {}): string =>
  nextWords({ id: "g", name: "G", next: { step, why }, unreadable: false, error: null, broken: { requirements: null, cv: null }, vacancies: [], requirements: null, cv: null, report: null, pdf: null, ...change });

test("vacancies to read are counted", () => {
  const why = 'the analysis of acorn-engineer-508ee7d2de is missing; the analysis of birch-1 is stale (vacancy "birch-1" changed)';
  const text = said("analysis", why, { vacancies: [...Array.from({ length: 4 }, () => vacancy("missing")), vacancy("stale"), vacancy("current")] });
  assert.equal(text, "4 vacancies are not read yet. 1 vacancy has changed since it was read.");
  assert.equal(said("analysis", why, { vacancies: [vacancy("missing")] }), "1 vacancy is not read yet.");
  assert.equal(said("analysis", why, { vacancies: [vacancy("broken"), vacancy("broken")] }), "2 vacancies have to be read again.");
  assert.deepEqual(["missing", "stale", "broken", "current", "unknown"].map((state) => analysisWords(state as "missing")), ["not read yet", "changed since it was read", "has to be read again", null, null]);
});

test("no step shows ids, files or commands", () => {
  const requirements = { state: "stale" as const, match: "stale" as const, vacancy_count: 1, list: [] };
  const steps: [Next["step"], string][] = [
    ["profile", "there is no candidate profile"],
    ["requirements", 'the merge is stale (the analysis of "acorn-1" changed; the list of vacancies of the group changed)'],
    ["match", "the match is stale (requirements.json is stale); the candidate corrected requirements/req-3; when a correction is about the merge, run npm run requirements:prepare -- g --again first"],
    ["confirmation", "3 items wait for the candidate's answer"],
    ["cv", "the CV is stale (match.json changed)"],
    ["check", "the report is stale (cv.json is stale)"],
    ["rewrite", "2 findings for the writer from the printed CV"],
    ["humanize", "1 style finding"],
    ["blocked", "2 texts of the CV not backed by the profile, no PDF is made"],
    ["pdf", "there is no PDF of this CV"],
    ["done", "the CV is checked: failed"],
  ];
  for (const [step, why] of steps) for (const known of [null, requirements]) {
    const text = said(step, why, { requirements: known });
    assert.match(text, /^[A-Z0-9].*\.”?$/, step);
    assert.doesNotMatch(text, /json|npm|acorn|req-|stale|the candidate|the merge|the match/, `${step}: ${text}`);
  }
  assert.equal(said("confirmation", "3 items wait for the candidate's answer"), "3 points wait for your answer.");
  assert.equal(said("confirmation", "0 items wait for the candidate's answer"), "The comparison with your profile waits for your answer.");
  assert.equal(said("rewrite", "1 finding for the writer"), "The check found 1 place to rewrite.");
});

test("a CV that is out of date says what has changed", () => {
  assert.equal(changedWords(["the list of vacancies of the group changed", 'the analysis of "acorn-1" changed', "requirements.json is stale", "match.json changed", "the candidate profile changed"]), "The list of vacancies, the requirements and your profile have changed since.");
  assert.equal(changedWords(["confirmation.json is stale"]), "Your answers have changed since.");
  assert.equal(changedWords(["cv.json: something else"]), "Something it was made from has changed since.");
});
