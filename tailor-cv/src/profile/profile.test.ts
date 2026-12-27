// The profile changed from the chat (#48).
// Cases:
// - set, add, remove and decide: every changed unit has the origin of the answer, the log has the old values;
// - every wrong change is listed and nothing is written;
// - earlier versions are kept and come back, also after a restore;
// - a source CV read again: the answers win, what no longer fits is named, nothing is lost silently;
// - a corrected number that stands in another unit too is named;
// - computed facts: years, gaps, the order of the jobs;
// - the summary for the ranking: backed and named skills, the texts of the places, no contacts and no name, null for what is missing;
// - the brief for a model: every reference is a unit, long texts are cut, no contacts, no name;
//   jobs and projects have their dates and the skills they show, and what the profile does not say is null;
// - the questions for missing facts come from the blocks of profile-data.md and from the match, once.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cvRead } from "../commands/cv-read.ts";
import { profileUnits } from "../contract/index.ts";
import type { CandidateProfile, GroupMatch, GroupRequirements } from "../contract/index.ts";
import {
  answersIn,
  listProfileHistory,
  profileDir,
  questionsInEffect,
  readMatch,
  readProfile,
  readProfileLog,
  readRequirements,
  replaceProfile,
  restoreProfile,
  updateProfile,
} from "../storage/index.ts";
import { GROUP, emptyRoot, exampleRoot, violationsOf } from "../storage/testing.ts";
import { candidateAnswers, changeProfile, oldNumbersLeft, replayChanges } from "./changes.ts";
import type { ProfileChange } from "./changes.ts";
import { computeFacts } from "./computed.ts";
import { briefRefs, candidateBrief, candidateSummary } from "./index.ts";
import { missingFacts } from "./missing.ts";

const NOW = new Date("2026-12-01T10:00:00.000Z");
const profileOf = (root: string): CandidateProfile => readProfile(root) as CandidateProfile;
const text = (root: string): string => readFileSync(join(profileDir(root), "profile.json"), "utf8");
const TODAY = { source: null, quote: null, date: "2026-12-01" };

test("answers change the profile with their origin and date, and the log keeps what was there", (t) => {
  const root = exampleRoot(t);
  const before = profileOf(root);
  const { profile } = updateProfile(
    root,
    [
      { op: "set", unit: "ach-pixel-diff-release", fields: { number: "900 stars" }, origin: "candidate" },
      { op: "set", unit: "job-sample-labs", fields: { industry: "Accounting software" }, origin: "agent_confirmed" },
      { op: "add", block: "job-sample-labs/projects", value: { id: "prj-imports", name: "CSV imports" }, origin: "candidate" },
      { op: "add", block: "achievements", value: { project: "prj-imports", result: "Made imports self-service" }, origin: "candidate" },
      { op: "add", block: "skills", value: { name: "Node.js", evidence: ["prj-imports"] }, origin: "candidate" },
      { op: "remove", unit: "skill-playwright", reason: "Never used it at work" },
      { op: "decide", kind: "override", rule: "GEN-07", subject: "Keep the hobby", warning: "It takes a line", refs: null },
    ],
    { now: NOW },
  );
  assert.deepEqual(profileOf(root), profile);
  const unit = (list: { id: string }[] | null, id: string): object | undefined => list?.find((entry) => entry.id === id);
  assert.deepEqual(unit(profile.achievements, "ach-pixel-diff-release"), {
    ...unit(before.achievements, "ach-pixel-diff-release"),
    number: "900 stars",
    origin: { kind: "candidate", ...TODAY },
  });
  assert.equal(profile.jobs?.[1]?.origin.kind, "agent_confirmed");
  assert.deepEqual(unit(profile.achievements, "ach-made-imports-self-service"), {
    id: "ach-made-imports-self-service",
    project: "prj-imports",
    result: "Made imports self-service",
    number: null,
    number_context: null,
    measure: null,
    contribution: null,
    own_part: null,
    how: null,
    ai_involved: null,
    origin: { kind: "candidate", ...TODAY },
  });
  assert.equal(unit(profile.skills, "skill-playwright"), undefined);
  assert.equal(profile.decisions?.at(-1)?.warning, "It takes a line");
  // Everything else is as it was.
  assert.deepEqual(profile.person, before.person);
  assert.deepEqual(profile.jobs?.[0], before.jobs?.[0]);

  const log = readProfileLog(profileDir(root));
  assert.equal(log.length, 7);
  assert.deepEqual(log[0]?.before, { number: null, origin: before.achievements?.find(({ id }) => id === "ach-pixel-diff-release")?.origin });
  assert.deepEqual(log[5]?.before, unit(before.skills, "skill-playwright"));
});

test("wrong changes are all listed and nothing is written", (t) => {
  const root = exampleRoot(t);
  const before = text(root);
  const change = (changes: unknown[]) => () => updateProfile(root, changes as ProfileChange[], { now: NOW });
  assert.deepEqual(violationsOf(change([{ op: "set", unit: "person", fields: { level: "Lead" } }, { op: "decide", kind: "override", rule: "GEN-07", subject: "x", warning: null }, {}])), [
    `/0: origin must be "candidate" or "agent_confirmed"`,
    "/1: an override needs the warning the candidate was given",
    "/2: op must be set, add, remove or decide",
  ]);
  assert.deepEqual(
    violationsOf(
      change([
        { op: "set", unit: "skill-rust", fields: { name: "Rust" }, origin: "candidate" },
        { op: "set", unit: "person", fields: { salary: "100" }, origin: "candidate" },
        { op: "add", block: "skills", value: { name: "typescript", evidence: ["prj-checkout"] }, origin: "candidate" },
        { op: "add", block: "wishes", value: { name: "x" }, origin: "candidate" },
        { op: "remove", unit: "contacts", reason: "private" },
      ]),
    ),
    [
      `/0: the profile has no unit "skill-rust"`,
      `/1: "person" has no field "salary" to set, use name, title, level`,
      `/2: "typescript" is already in skills: set the unit instead`,
      "/3: unknown block \"wishes\", use skills, achievements, jobs, projects, period_notes, languages, education/qualifications, education/certifications, hobbies, <job-id>/projects",
      `/4: "contacts" cannot be removed, set its fields to null`,
    ],
  );
  // The contract is the last word: a removed project still has achievements.
  assert.throws(change([{ op: "remove", unit: "prj-checkout", reason: "x" }]), { name: "ProfileError" });
  assert.equal(text(root), before);
  assert.deepEqual(listProfileHistory(profileDir(root)), []);
  updateProfile(root, [{ op: "set", unit: "person", fields: { level: "Lead" }, origin: "candidate" }], { now: NOW, check: true });
  assert.equal(text(root), before);
});

test("paths count in the profile before the changes", (t) => {
  const root = exampleRoot(t);
  const { languages } = profileOf(root);
  assert.ok(languages && languages.length > 1);
  const { profile } = changeProfile(
    profileOf(root),
    [
      { op: "remove", unit: "languages/0", reason: "x" },
      { op: "set", unit: "languages/1", fields: { level: "C2" }, origin: "candidate" },
    ],
    "2026-12-01",
  );
  assert.equal(profile.languages?.[0]?.name, languages[1]?.name);
  assert.equal(profile.languages?.[0]?.level, "C2");
});

test("a corrected number that another unit still has is named", (t) => {
  const add = (id: string, result: string): ProfileChange => ({ op: "add", block: "achievements", value: { id, project: "prj-checkout", result }, origin: "candidate" });
  const { profile } = changeProfile(
    profileOf(exampleRoot(t)),
    [add("ach-short", "Saved 210,000 EUR in 3 months"), add("ach-long", "The new check saved 210,000 EUR"), add("ach-other", "Saved 2,100 EUR")],
    "2026-12-01",
  );
  const next = changeProfile(profile, [{ op: "set", unit: "ach-short", fields: { result: "Saved 230,000 EUR in 3 months" }, origin: "candidate" }], "2026-12-02");
  assert.deepEqual(oldNumbersLeft(next.profile, next.applied), ["ach-long still says 210,000, which the change of ach-short replaced"]);
});

test("a correction names every place that still says the old thing", (t) => {
  const start = profileOf(exampleRoot(t));
  const add = (id: string, result: string, number: string | null = null, project = "prj-checkout"): ProfileChange => ({
    op: "add",
    block: "achievements",
    value: { id, project, result, number },
    origin: "candidate",
  });
  const left = (added: ProfileChange[], change: ProfileChange): string[] => {
    const { profile } = changeProfile(start, added, "2026-12-01");
    const next = changeProfile(profile, [change], "2026-12-02");
    return oldNumbersLeft(next.profile, next.applied);
  };
  const set = (fields: Record<string, unknown>): ProfileChange => ({ op: "set", unit: "ach-a", fields, origin: "candidate" });
  // One digit counts in the same project only, and a digit in a name never.
  assert.deepEqual(
    left(
      [add("ach-a", "Booking takes 2 minutes instead of 5"), add("ach-b", "2 minutes for a booking"), add("ach-s3", "Moved files to EC2"), add("ach-far", "Led 2 teams", null, "prj-design-system")],
      set({ result: "Booking takes 3 minutes instead of 5" }),
    ),
    ["ach-b still says 2, which the change of ach-a replaced"],
  );
  assert.deepEqual(left([add("ach-a", "Moved 37 teams", "37 teams")], set({ number: "10 teams" })), [
    "ach-a still says 37 in another field",
    'ach-a has the number "10 teams", but its result says "Moved 37 teams"',
  ]);
  assert.deepEqual(left([add("ach-a", "Moved 37 teams")], set({ number: "10 teams" })), ['ach-a has the number "10 teams", but its result says "Moved 37 teams"']);
  const twice = [add("ach-a", "Built the search alone."), add("ach-b", "Built the search alone; it is still in use")];
  const said = ['ach-b still says "Built the search alone.", which the change of ach-a took back'];
  assert.deepEqual(left(twice, set({ result: "Built the search with two others" })), said);
  assert.deepEqual(left(twice, { op: "remove", unit: "ach-a", reason: "Not mine" }), said);
  assert.deepEqual(left(twice, set({ how: "In Go" })), []);
});

test("a job without named projects gets one, for its achievements", (t) => {
  const roles = [{ title: "Tester", period: { start: "2016", end: "2017" } }];
  const { profile } = changeProfile(
    profileOf(exampleRoot(t)),
    [
      { op: "add", block: "jobs", value: { company: "Tiny Co", roles }, origin: "candidate" },
      { op: "add", block: "achievements", value: { project: "prj-work-at-tiny-co", result: "Found it" }, origin: "candidate" },
    ],
    "2026-12-01",
  );
  assert.equal(profile.jobs?.at(-1)?.projects[0]?.name, "Work at Tiny Co");
});

test("an earlier version comes back, and the restore can be undone", (t) => {
  const root = exampleRoot(t);
  const dir = profileDir(root);
  const first = text(root);
  updateProfile(root, [{ op: "set", unit: "person", fields: { level: "Lead" }, origin: "candidate" }], { now: NOW });
  const second = text(root);
  const [version = ""] = listProfileHistory(dir);
  restoreProfile(dir, version, new Date("2026-12-02T10:00:00.000Z"));
  assert.deepEqual(JSON.parse(text(root)), JSON.parse(first));
  // The change is not in the log of the version before it.
  assert.deepEqual(readProfileLog(dir), []);
  restoreProfile(dir, listProfileHistory(dir)[0] ?? "", new Date("2026-12-03T10:00:00.000Z"));
  assert.deepEqual(JSON.parse(text(root)), JSON.parse(second));
  assert.equal(readProfileLog(dir).length, 1);
  assert.throws(() => restoreProfile(dir, "../.."), { name: "StorageError" });
});

test("a source read again: the answers win, and what does not fit is named", (t) => {
  const root = exampleRoot(t);
  const dir = profileDir(root);
  const source = profileOf(root);
  updateProfile(
    root,
    [
      { op: "set", unit: "ach-checkout-conversion", fields: { number: "14%" }, origin: "candidate" },
      { op: "set", unit: "languages/0", fields: { level: "C2" }, origin: "candidate" },
      { op: "add", block: "skills", value: { name: "Node.js", evidence: ["prj-checkout"] }, origin: "candidate" },
      { op: "remove", unit: "skill-playwright", reason: "Never used it" },
      { op: "set", unit: "job-sample-labs", fields: { industry: "Accounting" }, origin: "candidate" },
    ],
    { now: NOW },
  );
  // The new CV has another order of languages, has Node.js itself, and one job less.
  const read: CandidateProfile = structuredClone(source);
  read.languages?.reverse();
  read.skills?.push({ id: "skill-node-js", name: "Node.js", kind: "technology", evidence: ["prj-checkout"], origin: source.jobs?.[0]?.origin ?? assert.fail() });
  read.jobs?.pop();
  const { kept, lost, archived } = replaceProfile(dir, { profile: read, coverage: {} }, { keepAnswers: true });
  const now = profileOf(root);
  assert.equal(kept, 4);
  assert.ok(archived);
  assert.equal(now.achievements?.[0]?.number, "14%");
  assert.equal(now.languages?.find(({ name }) => name === source.languages?.[0]?.name)?.level, "C2");
  const node = now.skills?.find(({ name }) => name === "Node.js");
  assert.deepEqual([node?.kind, node?.origin.kind], ["technology", "candidate"]);
  assert.ok(!now.skills?.some(({ name }) => name === "Playwright"));
  assert.ok(lost?.some((line) => /cannot be made again: set Sample Labs.*no unit "job-sample-labs"/.test(line)), lost?.join("\n"));

  // Without keeping them, every answer is named, and the version before is in the history.
  const forced = replaceProfile(dir, { profile: read, coverage: {} });
  assert.ok(forced.lost?.some((line) => line.startsWith("skills: Node.js (given on 2026-12-01)")));
  assert.ok(forced.lost?.some((line) => line.startsWith("taken out: Playwright")));
  assert.ok(!existsSync(join(dir, "profile-changes.json")));
  restoreProfile(dir, forced.archived ?? "");
  assert.equal(profileOf(root).achievements?.[0]?.number, "14%");
});

test("a correction is not made on another unit that got the same id", (t) => {
  const start = profileOf(exampleRoot(t));
  const add = (result: string): ProfileChange => ({ op: "add", block: "achievements", value: { id: "ach-support-tickets", project: "prj-checkout", result }, origin: "candidate" });
  const first = changeProfile(start, [add("Support tickets about payments fell")], "2026-12-01").profile;
  const { applied } = changeProfile(first, [{ op: "set", unit: "ach-support-tickets", fields: { number: "300 a month" }, origin: "candidate" }], "2026-12-02");
  const again = changeProfile(start, [add("Support tickets got a new form")], "2026-12-03").profile;
  const { profile, lost } = replayChanges(again, applied);
  assert.equal(profile.achievements?.find(({ id }) => id === "ach-support-tickets")?.number, null);
  assert.match(lost[0]?.reason ?? "", /is now "Support tickets got a new form"/);
  assert.equal(replayChanges(first, applied).lost.length, 0);
});

test("an answer that a restore undid is asked again, one that changed nothing is not", (t) => {
  const root = exampleRoot(t);
  const question = (field: string, unit: string | null = null) => ({ id: `pq-${field}`, unit, field, requirement_id: null, period: null, question: "?", decision: "answered" as const, answer: "x", date: "2026-12-01" });
  const asked = [question("region", "search"), question("github", "contacts"), question("hobbies")];
  const fields = (): string[] => questionsInEffect(root, asked).map(({ field }) => field);
  const start = profileOf(root);
  start.search.region = null;
  start.contacts.github = null;
  writeFileSync(join(profileDir(root), "profile.json"), JSON.stringify(start));
  const changes: ProfileChange[] = [
    { op: "set", unit: "search", fields: { region: "Iberia" }, origin: "candidate" },
    { op: "add", block: "hobbies", value: { name: "Go tournaments" }, origin: "candidate" },
  ];
  updateProfile(root, changes, { now: NOW });
  assert.deepEqual(fields(), ["region", "github", "hobbies"]);
  restoreProfile(profileDir(root), listProfileHistory(profileDir(root))[0] as string, NOW);
  assert.deepEqual(fields(), ["github"]);
  updateProfile(root, changes, { now: new Date("2026-12-02T10:00:00.000Z") });
  assert.deepEqual(fields(), ["region", "github", "hobbies"]);
});

test("a skill without evidence needs a recorded decision", (t) => {
  const start = profileOf(exampleRoot(t));
  const skill: ProfileChange = { op: "add", block: "skills", value: { id: "skill-rust", name: "Rust" }, origin: "candidate" };
  assert.match(violationsOf(() => changeProfile(start, [skill], "2026-12-01")).join(), /"Rust" has no evidence/);
  const decision: ProfileChange = { op: "decide", kind: "confirmation", rule: "GEN-12", subject: "Rust", warning: null, refs: ["skill-rust"] };
  const { profile, applied } = changeProfile(start, [skill, decision], "2026-12-01");
  assert.equal(profile.skills?.at(-1)?.evidence, null);
  assert.equal(replayChanges(start, applied).lost.length, 0);
  const evidence: ProfileChange = { op: "set", unit: "skill-typescript", fields: { evidence: null }, origin: "candidate" };
  assert.match(violationsOf(() => changeProfile(start, [evidence], "2026-12-01")).join(), /TypeScript/);
});

test("changes of one list that undo each other are refused", (t) => {
  const start = profileOf(exampleRoot(t));
  const set = (unit: string, fields: Record<string, unknown>): ProfileChange => ({ op: "set", unit, fields, origin: "candidate" });
  const remove = (unit: string): ProfileChange => ({ op: "remove", unit, reason: "x" });
  const run = (...changes: ProfileChange[]): string => violationsOf(() => changeProfile(start, changes, "2026-12-01")).join("\n");
  assert.match(run(remove("skill-playwright"), set("skill-playwright", { kind: "tool" })), /\/0: .*removed and changed/);
  assert.match(run(set("skill-playwright", { kind: "tool" }), remove("skill-playwright")), /removed and changed/);
  assert.match(run(set("search", { region: "EU" }), set("search", { region: "Iberia" })), /\/1: "region" of "search" is set twice/);
  assert.match(run(set("prj-checkout", { name: "Payments" }), remove("job-example-corp")), /\/0: .*removed by another change/);
  assert.ok(changeProfile(start, [set("search", { region: "EU" }), set("search", { time_zone: "Europe/Madrid" })], "2026-12-01"));
});

test("cv:read says which answers it would lose", async (t) => {
  const root = exampleRoot(t);
  t.mock.method(console, "log", () => {});
  const errors = t.mock.method(console, "error", () => {});
  const source = join(import.meta.dirname, "../cv-reader/index-cv/fixtures/llms-full.txt");
  await assert.rejects(cvRead.run([source, "--data", root]), /holds \d+ answers of the candidate:[\s\S]*skills: GraphQL \(given on 2026-10-22\)[\s\S]*Use --force/);
  await cvRead.run([source, "--data", root, "--force"]);
  assert.match(errors.mock.calls.map(({ arguments: [line] }) => String(line)).join("\n"), /not in the new profile:[\s\S]*skills: GraphQL/);
  assert.equal(listProfileHistory(profileDir(root)).length, 1);
  // Nothing to say about a profile without answers.
  assert.deepEqual(answersIn(profileDir(root)), []);
  assert.deepEqual(answersIn(join(emptyRoot(t), "profile")), []);
  writeFileSync(join(profileDir(root), "profile.json"), "broken");
  assert.equal(answersIn(profileDir(root)), null);
});

test("computed facts: years counted once, gaps by their shortest length, jobs newest first", (t) => {
  const profile = profileOf(exampleRoot(t));
  const [first, second] = profile.jobs ?? [];
  assert.ok(first && second);
  const facts = (roles: [string, string][][], projects = profile.projects) =>
    computeFacts(
      {
        ...profile,
        period_notes: null,
        projects,
        jobs: roles.map((periods, i) => ({ ...first, id: `job-${i}`, roles: periods.map(([start, end]) => ({ title: "x", period: { start, end }, description: null, duties: null })) })),
      },
      { now: NOW, gapMonths: 6 },
    );
  // 2020-01 to 2026-12, with a job inside it: seven years.
  assert.equal(facts([[["2020-01", "present"]], [["2021-01", "2022-01"]]]).total_years, 7);
  assert.equal(facts([[["2018", "2020"]]]).total_years, 2);
  assert.deepEqual(facts([[["2015", "2017"]], [["2020-02", "present"], ["2018-01", "2020-01"]]]).jobs_newest_first, ["job-1", "job-0"]);
  // July to December is six months, not more.
  assert.equal(facts([[["2019-01", "2020-06"]], [["2021-01", "present"]]], null).gaps, null);
  assert.deepEqual(facts([[["2019-01", "2020-06"]], [["2021-02", "present"]]], null).gaps, [{ period: { start: "2020-06", end: "2021-02" }, filled_by: null }]);
  assert.deepEqual(facts([[["2019-01", "2020-06"]], [["2021-02", "present"]]]).gaps?.[0]?.filled_by, ["prj-pixel-diff"]);
  // Years only: at the shortest, December 2019 to January 2020.
  assert.equal(facts([[["2018", "2019"]], [["2020", "present"]]], null).gaps, null);
});

test("missing facts are found by block and by the match, and not again once asked", (t) => {
  const root = exampleRoot(t);
  const requirements = readRequirements(root, GROUP) as GroupRequirements;
  const match = structuredClone(readMatch(root, GROUP) as GroupMatch);
  const profile = profileOf(root);
  const find = (changed: Partial<CandidateProfile>, asked: Parameters<typeof missingFacts>[1]["asked"] = []) => {
    const now = { ...profile, ...changed };
    return missingFacts(now, { requirements, match, asked, computed: computeFacts(now, { now: NOW, gapMonths: 6 }) }).facts;
  };
  const bare = find({
    contacts: { ...profile.contacts, phone: null },
    search: { ...profile.search, time_zone: null },
    projects: null,
    period_notes: null,
    achievements: (profile.achievements ?? []).filter(({ project }) => project !== "prj-pixel-diff"),
    skills: null,
    languages: null,
    education: { qualifications: null, certifications: null },
    jobs: (profile.jobs ?? []).map((job) => ({ ...job, industry: null })),
  });
  const seen = bare.map(({ unit, field }) => `${unit} ${field}`);
  for (const expected of ["contacts phone", "contacts github", "search time_zone", "job-sample-labs industry", "null projects", "null languages", "null education"]) {
    assert.ok(seen.includes(expected), `${expected} in ${seen.join(", ")}`);
  }
  assert.deepEqual(bare.find(({ block }) => block === "P-07")?.period, { start: "2020-06", end: "2021-02" });
  assert.equal(new Set(bare.map(({ id }) => id)).size, bare.length);

  const gap = match.matches.find(({ status }) => status !== "covered") ?? assert.fail();
  gap.question = "Have you done it elsewhere?";
  const [question] = find({}).filter(({ block }) => block === "match");
  assert.equal(question?.requirement_id, gap.requirement_id);
  const record = { ...question, decision: "skipped" as const, answer: null, date: "2026-11-01" } as Parameters<typeof missingFacts>[1]["asked"][number];
  assert.ok(!find({}, [record]).some(({ requirement_id }) => requirement_id === gap.requirement_id));
  assert.ok(candidateAnswers(profile).length > 0);
});

test("the summary for the ranking says what the profile says and nothing personal", () => {
  const profile = JSON.parse(readFileSync(new URL("../../contract/examples/profile.example.json", import.meta.url), "utf8")) as CandidateProfile;
  assert.deepEqual(candidateSummary(profile, NOW), {
    schema_version: "1.0",
    target_roles: ["Senior Frontend Engineer", "Frontend Tech Lead"],
    skills: ["TypeScript", "Playwright", "A/B testing", "GraphQL"].map((name) => ({ name, state: "backed" })),
    languages: [{ name: "English", level: "C1" }, { name: "German", level: "A2" }],
    places: { apply: ["Germany", "Netherlands"], current: "Lisbon, Portugal", relocation: "Ready to move to Berlin or Amsterdam in 2027." },
    work_formats: ["hybrid", "remote"],
    years_of_experience: computeFacts(profile, { now: NOW, gapMonths: 0 }).total_years,
  });

  const { search } = profile;
  const [typescript] = profile.skills!;
  const unbacked = { ...profile, decisions: null, skills: [...profile.skills!, { ...typescript!, id: "skill-typescript-2", evidence: null }] };
  assert.deepEqual(candidateSummary(unbacked, NOW).skills?.map(({ state }) => state), ["backed", "backed", "backed", "named"], "one entry for a name, with the better state");
  assert.deepEqual(candidateSummary({ ...profile, search: { ...search, apply_locations: null } }, NOW).places.apply, ["EU"]);
  const empty = candidateSummary(
    { ...profile, skills: null, languages: null, jobs: null, search: { ...search, target_roles: null, apply_locations: null, relocation: null, region: null, work_formats: null, current_city: null } },
    NOW,
  );
  assert.deepEqual(empty, {
    schema_version: "1.0", target_roles: null, skills: null, languages: null, places: { apply: null, current: null, relocation: null }, work_formats: null, years_of_experience: null,
  });
});

test("the brief for a model is short, names units and nothing personal", () => {
  const profile = JSON.parse(readFileSync(new URL("../../contract/examples/profile.example.json", import.meta.url), "utf8")) as CandidateProfile;
  const brief = candidateBrief(profile, NOW);
  const said = JSON.stringify(brief);
  for (const personal of ["Alex", "alex@example.com", "+351", "linkedin", "Trail running"]) assert.ok(!said.includes(personal), personal);
  const known = new Set(profileUnits(profile).map(({ ref }) => ref));
  const refs = briefRefs(brief);
  assert.deepEqual([...refs].filter((ref) => !known.has(ref)), []);
  assert.deepEqual([...known].filter((ref) => !refs.has(ref)), ["contacts", "note-2020-break", "hobbies/0"]);
  assert.equal(brief.jobs?.[0]?.projects?.[0]?.achievements?.[0]?.result, "Raised checkout conversion after a redesign of the payment step. (12%)");
  assert.equal(brief.jobs?.[0]?.roles[0]?.period, "2023-04 to present");
  assert.deepEqual(brief.jobs?.map(({ period, skills, projects }) => [period, skills, projects?.map((project) => project.skills)]), [
    ["2021-02 to present", "TypeScript", ["TypeScript, A/B testing", undefined]],
    ["2018 to 2020-06", undefined, [undefined]],
  ]);
  assert.equal(brief.projects_outside_jobs?.[0]?.skills, "TypeScript, Playwright");

  assert.deepEqual(candidateBrief({ ...profile, decisions: null }, NOW).skills_only_named, { "skill-graphql": "GraphQL" });
  const long = structuredClone(profile);
  long.jobs![0]!.projects[0]!.context = "word ".repeat(200);
  const context = candidateBrief(long, NOW).jobs![0]!.projects![0]!.context!;
  assert.ok(context.length <= 301 && context.endsWith("word…"), context);
  const empty = candidateBrief({ ...profile, skills: null, achievements: null, jobs: null, projects: null, languages: null, education: { qualifications: null, certifications: null } }, NOW);
  assert.deepEqual(empty, { person: empty.person, search: empty.search, total_years: null, jobs: null, projects_outside_jobs: null, skills: null, skills_only_named: null, languages: null, qualifications: null, certifications: null });
  assert.deepEqual([...briefRefs(empty)], ["person", "search"]);
});
