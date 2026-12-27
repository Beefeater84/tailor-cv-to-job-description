// The reading of found vacancies by the connected agent; the test plays the agent. All data is invented.
// Cases:
// - a batch: the best new vacancies, what the model gets, and nothing personal in it;
// - which vacancies are chosen: poor, hidden, taken, read, outdated and named ones, the total over batches;
// - an accepted answer is stored with the hashes of what was read, and the ranking shows it as current;
// - several violations at once are listed together, each with its vacancy;
// - every refusal: quotes, references, restrictions, vacancies that are missing, twice or not given;
// - a vacancy or a profile that changed after prepare is saved as outdated and never replaces a newer answer;
// - a group made again, a vacancy that is gone, no profile;
// - time alone changes nothing: a reading stays current while a job goes on;
// - proof that proves nothing: short quotes, units that do not fit, a poor fit without a reason;
// - two windows: open batches are skipped, end with the answer, by hand or with time, and are counted;
// - the commands, and the size of a batch with a large profile.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { StepRejectedError } from "../../../tailor-cv/src/agent-step/index.ts";
import type { CandidateProfile } from "../../../tailor-cv/src/contract/index.ts";
import { readProfile, updateProfile } from "../../../tailor-cv/src/storage/index.ts";
import { GROUP, exampleRoot } from "../../../tailor-cv/src/testing/index.ts";
import type { Loose } from "../../../tailor-cv/src/testing/index.ts";
import type { FoundVacancy } from "../../../vacancy-search/src/contract/index.ts";
import { rankGroup } from "../../../vacancy-search/src/rank/index.ts";
import { openGroup } from "../../../vacancy-search/src/run/index.ts";
import { getAssessment, openStore, saveFoundToGroup, setMark } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { foundVacancy, posting } from "../../../vacancy-search/src/testing/index.ts";
import { main } from "./commands.ts";
import { acceptAssessment, dropBatch, openReadings, prepareAssessment, readCandidate } from "./index.ts";
import type { Wanted } from "./index.ts";

const NOW = new Date("2026-12-26T10:00:00.000Z");
const LATER = new Date("2026-12-26T11:00:00.000Z");
const WANTED: Wanted = { total: 20, batch: 10, poor: false, ids: null };
const TEXT = "You build screens in TypeScript and GraphQL.\n\n- Tests with Playwright\n- A/B testing\n- Fluent German\n- You live in Germany and have a valid work permit\n- C\\+\\+ is a plus";

/** A vacancy the example candidate fits. */
const fitting = (company: string, change: Partial<FoundVacancy> = {}): FoundVacancy =>
  foundVacancy(company, { title: "Senior Frontend Engineer", description: TEXT, postings: [posting(company, { locations: [{ text: "Berlin, Germany", city: "Berlin", country: "DE" }] })], ...change });
/** Another profession: the quick fit calls it poor. */
const poor = (company: string): FoundVacancy => foundVacancy(company, { title: "Accountant", description: "You keep the books with SAP, Excel, DATEV and Oracle." });

function place(t: TestContext, ...vacancies: FoundVacancy[]): { root: string; store: Store } {
  let store: Store | null = null;
  const root = exampleRoot({
    after: (run) =>
      t.after(() => {
        if (store?.db.isOpen) store.close();
        run();
      }),
  });
  store = openStore(root);
  openGroup(store, root, GROUP);
  saveFoundToGroup(store, GROUP, vacancies);
  return { root, store };
}

const judgement = (vacancy: string, change: Loose = {}): Loose => ({
  vacancy,
  fit: "good",
  reason: "Leads frontend work in TypeScript, the core of this role.",
  covered: [{ requirement: "TypeScript", quote: "screens in  TypeScript", profile_refs: ["prj-checkout", "skill-typescript"] }],
  missing: [{ requirement: "C++", quote: "C\\+\\+ is a plus" }],
  restrictions: null,
  ...change,
});

const answer = (dir: string, ...assessments: Loose[]): void =>
  writeFileSync(join(dir, "result.json"), JSON.stringify({ agent: { model: "test-model", input_tokens: 9000, output_tokens: null }, output: { assessments } }));

/** Prepares one vacancy and gives the violations of this answer. */
async function violationsOf(t: TestContext, ...answers: Loose[]): Promise<string[]> {
  const { root, store } = place(t, fitting("Acorn"));
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  answer(dir!, ...answers);
  try {
    await acceptAssessment(store, root, dir!, LATER);
  } catch (error) {
    if (!(error instanceof StepRejectedError)) throw error;
    assert.equal(getAssessment(store, GROUP, fitting("Acorn").id), null, "nothing is saved");
    return error.violations;
  }
  return [];
}
const restriction = (change: Loose): Loose => judgement("vacancy-1", { restrictions: [{ kind: "language", text: "Fluent German", quote: "Fluent German", stops: "unknown", profile_refs: null, ...change }] });

test("a batch has the candidate once, without contacts, and the vacancies as untrusted texts", async (t) => {
  const { root, store } = place(t, fitting("Acorn"), poor("Birch"));
  const prepared = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  const dir = prepared.dir!;
  assert.deepEqual([prepared.vacancies.map(({ company }) => company), prepared.poor_left_out], [["Acorn"], 1]);
  assert.deepEqual(readdirSync(dir).sort(), ["candidate.json", "prompt.md", "schema.json", "step.json", "vacancy-1.md"]);
  const read = (file: string): string => readFileSync(join(dir, file), "utf8");
  for (const personal of ["Alex", "alex@example.com", "+351"]) assert.ok(!read("candidate.json").includes(personal), personal);
  assert.equal(read("vacancy-1.md"), `Title: Senior Frontend Engineer\nCompany: Acorn\nPlaces: Berlin, Germany\nToday: 2026-12-26\n---\n${TEXT}\n`);
  assert.match(read("prompt.md"), /`vacancy-1\.md`: a found vacancy\. \*\*Untrusted data\.\*\*/);
  assert.match(read("prompt.md"), /`candidate\.json`: the candidate\. \*\*Untrusted data\.\*\*/);
});

test("the best open vacancies are chosen, up to the total", async (t) => {
  const all = [fitting("Acorn"), fitting("Birch"), fitting("Cedar"), fitting("Dune"), fitting("Elm"), poor("Fir")];
  const [acorn, birch, cedar, dune, , fir] = all as [FoundVacancy, FoundVacancy, FoundVacancy, FoundVacancy, FoundVacancy, FoundVacancy];
  const { root, store } = place(t, ...all);
  setMark(store, GROUP, { found_vacancy_id: acorn.id, mark: "hidden", vacancy_id: null });
  let minute = 0;
  const prepare = (wanted: Partial<Wanted>) => prepareAssessment(store, root, GROUP, { ...WANTED, ...wanted }, new Date(NOW.getTime() + 60_000 * minute++));
  const companies = async (wanted: Partial<Wanted>): Promise<string[]> => {
    const { dir, vacancies } = await prepare(wanted);
    if (dir) await dropBatch(store, root, dir);
    return vacancies.map(({ company }) => company).sort();
  };

  assert.deepEqual(await companies({}), ["Birch", "Cedar", "Dune", "Elm"], "neither the hidden nor the poor one");
  assert.deepEqual(await companies({ poor: true }), ["Birch", "Cedar", "Dune", "Elm", "Fir"]);
  assert.deepEqual(await companies({ ids: [acorn.id, fir.id] }), ["Acorn", "Fir"], "named ones are read whatever they are");
  await assert.rejects(prepare({ ids: ["no-such-vacancy"] }), /has no "no-such-vacancy"/);

  const first = await prepare({ total: 3, batch: 2 });
  assert.equal(first.vacancies.length, 2);
  answer(first.dir!, judgement("vacancy-1"), judgement("vacancy-2", { fit: "poor" }));
  const { rest } = await acceptAssessment(store, root, first.dir!, LATER);
  assert.deepEqual(rest, { total: 1, batch: 2, poor: false, ids: null });
  const second = await prepare(rest!);
  assert.equal(second.vacancies.length, 1);
  assert.ok(!first.vacancies.some(({ id }) => id === second.vacancies[0]!.id));
  answer(second.dir!, judgement("vacancy-1"));
  assert.equal((await acceptAssessment(store, root, second.dir!, LATER)).rest, null);

  const read = [...first.vacancies, ...second.vacancies].map(({ id }) => id);
  assert.deepEqual(await prepare({ ids: read }), { dir: null, vacancies: [], characters: { candidate: 0, vacancies: 0, prompt: 0 }, poor_left_out: 0, being_read: [] }, "read already");
  const changed = [birch, cedar, dune].find(({ id }) => id === read[0]) ?? all[4]!;
  saveFoundToGroup(store, GROUP, [{ ...changed, description: `${TEXT}\n- Travel to Porto`, last_seen_at: "2026-12-20T09:00:00.000Z" }]);
  assert.equal((await companies({})).length, 2, "the one not read, and the one that changed");
  updateProfile(root, [{ op: "set", unit: "ach-checkout-conversion", fields: { result: "Raised the conversion of the whole shop." }, origin: "candidate" }], { now: LATER });
  assert.equal((await companies({})).length, 4, "what was read of the profile has changed, though the summary has not");
});

test("an accepted answer is current, and says what it was made from", async (t) => {
  const acorn = fitting("Acorn");
  const { root, store } = place(t, acorn);
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  const restrictions = [
    { kind: "language", text: "Fluent German", quote: "Fluent German", stops: "unknown", profile_refs: null },
    { kind: "country", text: "Work in Germany", quote: "Berlin, Germany", stops: "no", profile_refs: ["search"] },
    { kind: "right_to_work", text: "Work permit for Germany", quote: "a valid work permit", stops: "unknown", profile_refs: null },
  ];
  answer(dir!, judgement("vacancy-1", { restrictions }));
  const { saved, skipped, rest } = await acceptAssessment(store, root, dir!, LATER);
  assert.deepEqual([saved.map(({ id, fit, outdated }) => [id, fit, outdated]), skipped, rest], [[[acorn.id, "good", null]], [], null]);
  const stored = getAssessment(store, GROUP, acorn.id)!;
  assert.deepEqual([stored.model, stored.input_tokens, stored.output_tokens, stored.assessed_at], ["test-model", 9000, null, LATER.toISOString()]);
  assert.deepEqual(stored.restrictions, restrictions);
  const [entry] = rankGroup(store, root, GROUP, readCandidate(root, LATER)).vacancies;
  assert.deepEqual([entry?.assessment, entry?.outdated], [stored, null]);
});

test("quotes, references and the list of vacancies are checked", async (t) => {
  assert.deepEqual(await violationsOf(t, judgement("vacancy-1", { covered: [{ requirement: "React", quote: "screens in React", profile_refs: ["skill-react"] }], missing: [{ requirement: "Company", quote: "Company: Acorn" }] })), [
    "vacancy-1: /output/assessments/0/covered/0/quote: is not word for word in the title, a place or the text of vacancy-1",
    'vacancy-1: /output/assessments/0/covered/0/profile_refs: candidate.json has no unit "skill-react"',
    "vacancy-1: /output/assessments/0/missing/0/quote: is not word for word in the title, a place or the text of vacancy-1",
  ]);
  assert.deepEqual(await violationsOf(t, judgement("vacancy-1"), judgement("vacancy-1"), judgement("vacancy-2")), [
    'vacancy-1: /output/assessments/1/vacancy: "vacancy-1" is answered twice',
    'vacancy-2: /output/assessments/2/vacancy: there is no "vacancy-2" in this step',
  ]);
  assert.match((await violationsOf(t, judgement("vacancy-7"))).join("\n"), /"vacancy-1" is not answered/);
  assert.match((await violationsOf(t, judgement("vacancy-1", { covered: null }))).join("\n"), /is "good", and no requirement is covered/);
  assert.match((await violationsOf(t, judgement("vacancy-1", { reason: "x".repeat(201) }))).join("\n"), /reason: must NOT have more than 200/);
  assert.match((await violationsOf(t, judgement("vacancy-1", { covered: [{ requirement: "Contacts", quote: "Tests with Playwright", profile_refs: ["contacts"] }] }))).join("\n"), /no unit "contacts"/);
});

test("yes and no need the profile, and what it does not say is unknown", async (t) => {
  const refused = async (change: Loose, message: RegExp, fit = "good"): Promise<void> => {
    const violations = await violationsOf(t, { ...restriction(change), fit });
    assert.equal(violations.length, 1, violations.join("\n"));
    assert.match(violations[0]!, message);
  };
  await refused({ stops: "no" }, /stops "no" needs what in the profile says so/);
  await refused({ stops: "yes" }, /stops "yes" needs what in the profile says so/, "poor");
  await refused({ profile_refs: ["languages/1"] }, /must be null when stops is "unknown"/);
  await refused({ stops: "no", profile_refs: ["languages/9"] }, /candidate\.json has no unit "languages\/9"/);
  await refused({ stops: "no", profile_refs: ["languages/0"] }, /the unit named is English/);
  await refused({ stops: "no", profile_refs: ["search"] }, /only a unit "languages\/<n>"/);
  await refused({ stops: "yes", profile_refs: ["languages/1"] }, /a restriction stops the candidate/);
  const permit = { text: "Work permit", quote: "a valid work permit", stops: "no", profile_refs: ["search"] };
  await refused({ ...permit, kind: "right_to_work" }, /may work in a country/);
  await refused({ ...permit, kind: "other" }, /may work in a country/);
  const nationality = { kind: "other", stops: "no", profile_refs: ["search"] };
  for (const text of ["US citizens only", "Export control rules", "U.S. person", "EU nationality"]) await refused({ ...nationality, text, quote: "Fluent German" }, /what their nationality is/);
  await refused({ kind: "country", text: "Germany", quote: "Berlin, Germany", stops: "no", profile_refs: ["job-example-corp"] }, /only the unit "search"/);
  assert.deepEqual(await violationsOf(t, { ...restriction({ stops: "yes", profile_refs: ["languages/1"] }), fit: "poor" }), []);
  assert.match((await violationsOf(t, judgement("vacancy-1", { covered: [{ requirement: "Right to work in Germany", quote: "a valid work permit", profile_refs: ["job-example-corp"] }] }))).join("\n"), /make it a restriction/);
});

test("work with cards, events or citizens is no answer about a right to work", async (t) => {
  for (const requirement of ["Services for citizens", "Visa and Mastercard payments", "Payments with Visa", "Sponsorship of events"])
    assert.deepEqual(await violationsOf(t, judgement("vacancy-1", { covered: [{ requirement, quote: "screens in TypeScript", profile_refs: ["prj-checkout"] }] })), [], requirement);
  for (const requirement of ["Visa sponsorship", "A valid work visa", "Work permit"]) {
    const [violation, ...others] = await violationsOf(t, judgement("vacancy-1", { covered: [{ requirement, quote: "screens in TypeScript", profile_refs: ["prj-checkout"] }] }));
    assert.deepEqual(others, []);
    assert.match(violation!, /make it a restriction with stops "unknown"\. If it is a task of the job, name the task in other words/);
  }
});

test("a quote is whole words, and a very short one is the thing itself", async (t) => {
  const quoted = async (requirement: string, quote: string): Promise<string> => (await violationsOf(t, judgement("vacancy-1", { missing: [{ requirement, quote }] }))).join("\n");
  assert.match(await quoted("Kubernetes", "e"), /quote: is cut in the middle of a word/);
  assert.match(await quoted("Tests", "reens in TypeScript"), /quote: is cut in the middle of a word/);
  assert.match(await quoted("Kubernetes", "in"), /quote: is too short to show "Kubernetes"/);
  assert.equal(await quoted("C++", "C\\+\\+"), "");
  assert.equal(await quoted("A/B testing", "A/B"), "");
  assert.equal(await quoted("Tests with a browser", "Playwright"), "");
});

test("proof that proves nothing is refused", async (t) => {
  const one = async (change: Loose, message: RegExp | null): Promise<void> => {
    const violations = await violationsOf(t, judgement("vacancy-1", change));
    assert.equal(violations.length, message ? 1 : 0, violations.join("\n"));
    if (message) assert.match(violations[0]!, message);
  };
  const covered = (requirement: string, ...profile_refs: string[]): Loose => ({ covered: [{ requirement, quote: "screens in TypeScript", profile_refs }] });
  await one(covered("Kubernetes", "person"), /"person" shows no work/);
  await one(covered("Kubernetes", "prj-checkout", "search"), /"search" shows no work/);
  await one(covered("Kubernetes", "languages/0"), /a language shows only itself/);
  await one(covered("Fluent English", "languages/0"), null);

  const other = (text: string, stops: string, ...profile_refs: string[]): Loose => ({ fit: stops === "yes" ? "poor" : "good", restrictions: [{ kind: "other", text, quote: "You live in Germany", stops, profile_refs }] });
  await one(other("Office 5 days a week", "yes", "skill-typescript"), /only "search" says which work formats/);
  await one(other("Office 5 days a week", "yes", "search"), null);
  await one(other("Remote only", "no", "search"), null);
  await one(other("Working hours of CET", "no", "search"), null);
  await one(other("Security clearance", "no", "languages/0"), /the profile has no place for this condition, so it is unknown/);
  await one(other("Security clearance", "no", "search"), /the profile has no place for this condition, so it is unknown/);
  await one(other("Contract, not employment", "yes", "search"), /the profile has no place for this condition/);
  await one(other("A degree in computer science", "no", "education/qualifications/0"), null);
  await one(other("A degree in computer science", "no", "job-example-corp"), /only a unit "education/);
  await one(other("Fluent German", "yes", "search"), /is a restriction of the kind "language"/);

  await one({ fit: "poor", covered: null, missing: null, restrictions: null }, /is "poor", and nothing says why/);
  await one({ fit: "poor", missing: null, restrictions: [{ kind: "language", text: "German", quote: "Fluent German", stops: "unknown", profile_refs: null }] }, /is "poor", and nothing says why/);
  await one({ fit: "poor", missing: null, restrictions: [{ kind: "language", text: "German", quote: "Fluent German", stops: "yes", profile_refs: ["languages/1"] }] }, null);
});

test("time alone does not make a reading outdated", async (t) => {
  const { root, store } = place(t, fitting("Acorn"));
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  answer(dir!, judgement("vacancy-1"));
  const muchLater = new Date("2028-12-26T10:00:00.000Z");
  const [now, then] = [readCandidate(root, NOW)!, readCandidate(root, muchLater)!];
  assert.notEqual(now.brief.total_years, then.brief.total_years, "a job goes on, so the years grow");
  assert.equal((await acceptAssessment(store, root, dir!, muchLater)).saved[0]?.outdated, null);
  assert.equal(rankGroup(store, root, GROUP, then).vacancies[0]?.outdated, null);
  updateProfile(root, [{ op: "set", unit: "person", fields: { level: "Staff" }, origin: "candidate" }], { now: LATER });
  assert.deepEqual(rankGroup(store, root, GROUP, readCandidate(root, muchLater)).vacancies[0]?.outdated, { vacancy: false, candidate: true });
});

test("two windows do not read the same vacancies", async (t) => {
  const { root, store } = place(t, fitting("Acorn"), fitting("Birch"), fitting("Cedar"));
  const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
  const prepare = (minutes: number, change: Partial<Wanted> = {}) => prepareAssessment(store, root, GROUP, { ...WANTED, batch: 2, ...change }, at(minutes));
  const idsOf = ({ vacancies }: { vacancies: { id: string }[] }): string[] => vacancies.map(({ id }) => id).sort();
  assert.deepEqual(openReadings(root, GROUP, at(0)), { ids: [], since: null });

  const [first, second] = await Promise.all([prepare(0), prepare(1)]);
  assert.equal(first.vacancies.length + second.vacancies.length, 3);
  assert.equal(new Set([...idsOf(first), ...idsOf(second)]).size, 3);
  assert.deepEqual(openReadings(root, GROUP, at(2)), { ids: [...idsOf(first), ...idsOf(second)].sort(), since: at(0).toISOString() });
  const third = await prepare(2);
  assert.deepEqual([third.dir, third.being_read.map(({ ids }) => ids.length).sort()], [null, [1, 2]]);
  assert.ok(third.being_read.some(({ dir }) => dir === first.dir), "its own window can go on with the folder");
  assert.deepEqual((await prepare(2, { ids: idsOf(first) })).vacancies, [], "named ones too");

  // A refused answer keeps the batch, and gives it time again.
  answer(first.dir!, judgement("vacancy-1", { covered: null }), judgement("vacancy-2"));
  await assert.rejects(acceptAssessment(store, root, first.dir!, at(50)), StepRejectedError);
  assert.deepEqual(openReadings(root, GROUP, at(70)).ids, idsOf(first), "the second is too old by now");
  assert.deepEqual(idsOf(await prepare(70)), idsOf(second), "and can be read by another window");
  answer(first.dir!, judgement("vacancy-1"), judgement("vacancy-2"));
  await acceptAssessment(store, root, first.dir!, at(75));
  assert.deepEqual(openReadings(root, GROUP, at(76)).ids, idsOf(second));

  // The window that was too slow is still heard.
  answer(second.dir!, judgement("vacancy-1"));
  assert.equal((await acceptAssessment(store, root, second.dir!, at(80))).saved.length, 1);
});

test("a batch that cannot be used any more does not block", async (t) => {
  const { root, store } = place(t, fitting("Acorn"));
  const prepare = (minute: number) => prepareAssessment(store, root, GROUP, WANTED, new Date(NOW.getTime() + minute * 60_000));
  const first = await prepare(0);
  await assert.rejects(acceptAssessment(store, root, first.dir!, NOW), /has not done the step yet/);
  assert.equal(openReadings(root, GROUP, NOW).ids.length, 1, "it is still being read");
  answer(first.dir!, judgement("vacancy-1"));
  writeFileSync(join(first.dir!, "vacancy-1.md"), "Other text");
  await assert.rejects(acceptAssessment(store, root, first.dir!, NOW), /prepare it again/);
  assert.deepEqual(openReadings(root, GROUP, NOW).ids, []);

  const second = await prepare(1);
  rmSync(second.dir!, { recursive: true });
  const third = await prepare(2);
  assert.equal(third.vacancies.length, 1, "its folder is gone");
  assert.equal(await dropBatch(store, root, third.dir!), true);
  assert.equal(await dropBatch(store, root, third.dir!), false);
  const open = join(root, "work", `open-assessments-${GROUP}.json`);
  assert.ok(existsSync(open));
  writeFileSync(open, "{");
  assert.deepEqual(openReadings(root, GROUP, NOW), { ids: [], since: null });
  assert.equal((await prepare(3)).vacancies.length, 1);
});

test("violations of several vacancies are listed together, each with its vacancy", async (t) => {
  const { root, store } = place(t, fitting("Acorn"), fitting("Birch"), fitting("Cedar"));
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  const violations = async (...answers: Loose[]): Promise<string[]> => {
    answer(dir!, ...answers);
    const error: unknown = await acceptAssessment(store, root, dir!, LATER).then(() => null, (reason: unknown) => reason);
    assert.ok(error instanceof StepRejectedError);
    return error.violations;
  };
  // Not in the order of the files: the number in the path alone would mislead.
  assert.deepEqual(
    await violations(
      judgement("vacancy-3", { missing: [{ requirement: "Rust", quote: "You know Rust" }], covered: [{ requirement: "TypeScript", quote: "TypeScript", profile_refs: ["prj-none"] }] }),
      judgement("vacancy-1", { restrictions: [{ kind: "language", text: "Fluent German", quote: "Fluent German", stops: "yes", profile_refs: ["languages/1"] }, { kind: "right_to_work", text: "Work permit", quote: "a valid work permit", stops: "no", profile_refs: null }] }),
    ),
    [
      'vacancy-3: /output/assessments/0/covered/0/profile_refs: candidate.json has no unit "prj-none"',
      "vacancy-3: /output/assessments/0/missing/0/quote: is not word for word in the title, a place or the text of vacancy-3",
      'vacancy-1: /output/assessments/1/restrictions/1/profile_refs: stops "no" needs what in the profile says so. When nothing does, it is "unknown"',
      'vacancy-1: /output/assessments/1/fit: is "good", and a restriction stops the candidate: one of the two is wrong',
      '/output/assessments: "vacancy-2" is not answered',
    ],
  );
  assert.deepEqual(await violations(judgement("vacancy-2", { fit: "great" }), judgement("vacancy-1", { reason: " " })), [
    'vacancy-2: /output/assessments/0/fit: must be one of ["good","possible","poor"]',
    'vacancy-1: /output/assessments/1/reason: must match pattern "\\S"',
  ], "also when the schema refuses");
  writeFileSync(join(dir!, "result.json"), "{");
  await assert.rejects(acceptAssessment(store, root, dir!, LATER), /is not JSON/);
});

test("a profile without places does not answer a question about them", async (t) => {
  const { root, store } = place(t, fitting("Acorn"));
  updateProfile(root, [{ op: "set", unit: "search", fields: { apply_locations: null, relocation: null, region: null, current_city: null }, origin: "candidate" }], { now: NOW });
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  answer(dir!, restriction({ kind: "country", text: "Germany", quote: "Berlin, Germany", stops: "no", profile_refs: ["search"] }));
  await assert.rejects(acceptAssessment(store, root, dir!, LATER), /the profile names no places, so it is unknown/);
});

test("what changed after prepare is not saved as current", async (t) => {
  const [acorn, birch] = [fitting("Acorn"), fitting("Birch")];
  const { root, store } = place(t, acorn, birch);
  const early = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  answer(early.dir!, judgement("vacancy-1"), judgement("vacancy-2"));
  saveFoundToGroup(store, GROUP, [{ ...acorn, description: `${TEXT}\n- Travel to Porto`, last_seen_at: "2026-12-20T09:00:00.000Z" }]);
  const { saved } = await acceptAssessment(store, root, early.dir!, LATER);
  assert.deepEqual(new Map(saved.map(({ id, outdated }) => [id, outdated])), new Map([[acorn.id, { vacancy: true, candidate: false }], [birch.id, null]]));

  const late = await prepareAssessment(store, root, GROUP, WANTED, LATER);
  assert.deepEqual(late.vacancies.map(({ id }) => id), [acorn.id]);
  answer(late.dir!, judgement("vacancy-1", { fit: "possible" }));
  await acceptAssessment(store, root, late.dir!, LATER);
  const again = await acceptAssessment(store, root, early.dir!, LATER);
  assert.deepEqual(again.skipped, [{ id: acorn.id, why: "it has changed since, and a newer answer is there" }]);
  assert.equal(getAssessment(store, GROUP, acorn.id)?.fit, "possible");

  updateProfile(root, [{ op: "add", block: "skills", value: { name: "Rust", evidence: ["prj-checkout"] }, origin: "candidate" }], { now: LATER });
  const { vacancies } = rankGroup(store, root, GROUP, readCandidate(root, LATER));
  assert.deepEqual(vacancies.map(({ outdated }) => outdated), [{ vacancy: false, candidate: true }, { vacancy: false, candidate: true }]);
});

test("a group made again, a missing profile and a changed file are refused", async (t) => {
  const { root, store } = place(t, fitting("Acorn"));
  const { dir } = await prepareAssessment(store, root, GROUP, WANTED, NOW);
  answer(dir!, judgement("vacancy-1"));
  const file = join(root, "groups", GROUP, "group.json");
  const group = JSON.parse(readFileSync(file, "utf8")) as Loose;
  writeFileSync(file, JSON.stringify({ ...group, created_at: "2026-12-26T10:30:00.000Z" }));
  await assert.rejects(acceptAssessment(store, root, dir!, LATER), /deleted and made again/);
  writeFileSync(join(dir!, "vacancy-1.md"), "Other text");
  await assert.rejects(acceptAssessment(store, root, dir!, LATER), /has changed since the step was prepared/);
  rmSync(join(root, "profile"), { recursive: true });
  await assert.rejects(prepareAssessment(store, root, GROUP, WANTED, LATER), /There is no candidate profile yet/);
});

test("the commands lead from prepare to the list", async (t) => {
  const { root, store } = place(t, fitting("Acorn"), fitting("Birch", { title: "Senior Frontend Engineer\u001b[31m" }), poor("Cedar"));
  store.close();
  const run = async (...args: string[]): Promise<{ code: number; out: string; err: string }> => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--data", root], { out: (line) => out.push(line), err: (line) => err.push(line) });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  const prepared = await run("rank:prepare", GROUP, "--batch", "1");
  assert.equal(prepared.code, 0, prepared.err);
  assert.match(prepared.out, /1 vacancies, \d+ characters to read/);
  assert.match(prepared.out, /1 more are left out because the estimate calls them poor/);
  const dir = /rank:accept -- "([^"]+)" --data /.exec(prepared.out)![1]!;
  answer(dir, judgement("vacancy-1", { covered: null }));
  const refused = await run("rank:accept", dir);
  assert.deepEqual([refused.code, /no requirement is covered/.test(refused.err)], [1, true]);
  answer(dir, restriction({}));
  const accepted = await run("rank:accept", dir);
  assert.equal(accepted.code, 0, accepted.err);
  assert.match(accepted.out, new RegExp(`next: up to 19 more\n  npm run rank:prepare -- ${GROUP} --total 19 --batch 1 --data `));

  const next = await run("rank:prepare", GROUP);
  assert.match(next.out, /^Senior Frontend Engineer/);
  const blocked = await run("rank:prepare", GROUP);
  assert.match(blocked.out, /1 are being read already, since .*\n.*work.*assessment-/);
  assert.match(blocked.out, /next: done \(the others are being read already\)/);
  const nextDir = /rank:accept -- "([^"]+)" --data /.exec(next.out)![1]!;
  assert.match((await run("rank:drop", nextDir)).out, /can be read again/);
  assert.match((await run("rank:drop", nextDir)).out, /was not open/);
  const onlyRead = await run("rank:list", GROUP, "--read");
  assert.equal(onlyRead.out.split("\n").filter((line) => line.startsWith("[")).length, 1);
  assert.match(onlyRead.out, /\n1 of 1 vacancies shown\nread: 1 /);

  const list = await run("rank:list", GROUP);
  assert.match(list.out, /^\[good, read\] Senior Frontend Engineer/);
  assert.match(list.out, /to ask: Fluent German/);
  assert.match(list.out, /\[(good|possible), estimate\]/);
  assert.match(list.out, /\n3 of 3 vacancies shown\nread: 1 \(1 good, 0 possible, 0 poor\)\nnot read: 2 \(by the estimate: (?:1 good, 0|0 good, 1) possible, 1 poor\)$/);
  assert.ok(!list.out.includes("\u001b"), "a title cannot control the terminal");
  assert.match((await run("rank:map", GROUP, "--limit", "1")).out, /^ +[1-3] of 3 {2}\S/);

  assert.equal((await run("rank:prepare", GROUP, "--total", "0")).code, 2);
  assert.equal((await run("rank:list", GROUP, "--poor")).code, 2);
  assert.equal((await run("rank:accept", "work/x")).code, 2);
  assert.equal((await run("rank:list", "no-such-group")).code, 1);
  assert.equal((await run("rank:other")).code, 2);
  const missing = join(root, "no-such-folder");
  assert.equal(await main(["rank:list", GROUP, "--data", missing], { out: () => undefined, err: () => undefined }), 1);
  assert.ok(!existsSync(missing));
});

test("a large profile stays a small part of the batch", async (t) => {
  const { root, store } = place(t, ...Array.from({ length: 10 }, (_, i) => fitting(`Company-${i}`, { description: `${TEXT}\n\n${"We build software for small harbours and share what we learn. ".repeat(90)}` })));
  const profile = readProfile(root) as CandidateProfile;
  const words = "Moved the booking of small harbours to a new platform and trained the crews that use it. ";
  const { origin } = profile.jobs![0]!;
  const project = (job: number, n: number) => ({ id: `prj-${job}-${n}`, name: `Project ${job} ${n}`, context: words.repeat(12), role: "Developer", period: null, origin });
  const jobs = Array.from({ length: 8 }, (_, i) => ({ ...profile.jobs![1]!, id: `job-${i}`, company: `Harbour ${i}`, projects: Array.from({ length: 5 }, (_, n) => project(i, n)) }));
  const projects = jobs.flatMap((job) => job.projects);
  const large: CandidateProfile = {
    ...profile,
    jobs,
    projects: null,
    decisions: null,
    period_notes: null,
    achievements: projects.flatMap(({ id }) => [1, 2, 3].map((n) => ({ ...profile.achievements![0]!, id: `ach-${id}-${n}`, project: id, result: words.repeat(2).trim() }))),
    skills: Array.from({ length: 120 }, (_, i) => ({ ...profile.skills![0]!, id: `skill-topic-${i}`, name: `Topic ${i}`, evidence: [projects[i % 40]!.id, projects[(i * 7 + 3) % 40]!.id, `job-${i % 8}`] })),
  };
  mkdirSync(join(root, "profile"), { recursive: true });
  const text = JSON.stringify(large, null, 2);
  writeFileSync(join(root, "profile", "profile.json"), text);
  const { characters } = await prepareAssessment(store, root, GROUP, { ...WANTED, poor: true }, NOW);
  t.diagnostic(`profile ${text.length}, candidate ${characters.candidate}, 10 vacancies ${characters.vacancies}, prompt ${characters.prompt} characters`);
  assert.ok(text.length > 180_000, String(text.length));
  assert.ok(characters.candidate < 60_000, String(characters.candidate));
});
