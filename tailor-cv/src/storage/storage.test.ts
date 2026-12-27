// The storage of `data/`.
// Cases:
// - ids are safe folder names; a path in place of an id is refused everywhere;
// - a vacancy is identified by its URL: added, unchanged, replaced;
// - a text from the interface of a job source (`api`) needs no confirmation, as one read by a rule; the hashes of
//   vacancies stored before it stay the same;
// - groups: same names, rename, a vacancy in several groups, delete keeps the vacancies;
// - the three-vacancy group goes through every step with the right counts; a fourth vacancy makes the CV stale;
// - a merge with broken references lists every violation and writes nothing;
// - what makes results stale and what does not;
// - the candidate's answers: kept by a new analysis, asked again only for new or changed items, carried by a rerun;
// - the CV needs every answer; history keeps the previous CV, a revision does not add to it;
// - no temporary files are left;
// - the review of PR #66, one test per point ("review 1" and so on);
// - what the review of #57 left over: the page value, problems only a new merge takes in, the changes of a rerun.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cvDraft, matchDraft, requirementsDraft } from "../contract/index.ts";
import type { GroupMatch, GroupRequirements, TailoredCv, Vacancy, VacancyAnalysis } from "../contract/index.ts";
import {
  addToGroup,
  addVacancy,
  findVacancy,
  answerVacancy,
  confirmGroup,
  createGroup,
  deleteGroup,
  groupStatus,
  isSafeId,
  listGroups,
  listHistory,
  listVacancies,
  matchChanges,
  openItems,
  readAnalysis,
  readConfirmation,
  readCv,
  readGroup,
  readMatch,
  readRequirements,
  readVacancy,
  recordProfileQuestions,
  refreshRequirements,
  removeFromGroup,
  renameGroup,
  requirementChanges,
  saveAnalysis,
  saveCv,
  saveMatch,
  saveRequirements,
  stepInputs,
  unplacedProblems,
} from "./index.ts";
import { vacancyHash } from "./inputs.ts";
import { openVacancyItems } from "./vacancies.ts";
import {
  EXAMPLE_ROOT,
  GROUP,
  KESTREL,
  NIMBUS,
  ORBIT,
  PAPERLANE,
  analysisDraft,
  emptyRoot,
  exampleRoot,
  vacancy,
  violationsOf,
} from "./testing.ts";
import type { Loose } from "./testing.ts";

const MERGE = requirementsDraft(readRequirements(EXAMPLE_ROOT, GROUP) as GroupRequirements);
const MATCH = matchDraft(readMatch(EXAMPLE_ROOT, GROUP) as GroupMatch);
const CV = cvDraft(readCv(EXAMPLE_ROOT, GROUP) as TailoredCv);
const draftOf = (id: string): Loose => structuredClone(analysisDraft(readAnalysis(EXAMPLE_ROOT, id) as VacancyAnalysis));

/** The merge of the example with the fourth vacancy. */
function mergeOfFour(): Loose {
  const merge: Loose = structuredClone(MERGE);
  const member = (requirement_id: string): object => ({ vacancy_id: KESTREL, requirement_id });
  merge.requirements.find((r: Loose) => r.id === "mreq-typescript").members.push(member("req-typescript"));
  merge.requirements.find((r: Loose) => r.id === "mreq-browser-tests").members.push(member("req-playwright"));
  merge.requirements.push({ id: "mreq-accessibility", text: "Web accessibility", kind: "competency", members: [member("req-accessibility")] });
  return merge;
}

function matchOfFour(): Loose {
  const match: Loose = structuredClone(MATCH);
  match.matches.push({ requirement_id: "mreq-accessibility", status: "gap", units: null, missing: null, question: null });
  return match;
}

test("ids are safe folder names", () => {
  for (const id of ["a", "senior-frontend", "com10", "con-2"]) assert.ok(isSafeId(id), id);
  for (const id of ["", "..", "a/b", "a\\b", "C:", "a.b", "A", "a b", "-a", "a-", "con", "nul", "lpt1", "a\n", "x".repeat(81)]) {
    assert.ok(!isSafeId(id), JSON.stringify(id));
  }
});

test("a path in place of an id is refused", (t) => {
  const root = exampleRoot(t);
  for (const id of ["../vacancies", `../groups/${GROUP}`, "..", "C:\\Windows", ""]) {
    for (const run of [
      () => readGroup(root, id),
      () => readVacancy(root, id),
      () => deleteGroup(root, id),
      () => renameGroup(root, id, "x"),
      () => addToGroup(root, GROUP, [id]),
      () => groupStatus(root, id),
      () => saveAnalysis(root, id, {}),
    ]) {
      assert.throws(run, { name: "StorageError", code: "invalid_id" });
    }
  }
});

test("a vacancy is identified by its URL", (t) => {
  const root = emptyRoot(t);
  const first = addVacancy(root, vacancy());
  assert.equal(first.status, "added");
  assert.match(first.id, /^sample-works-engineer-[0-9a-f]{10}$/);
  assert.deepEqual(addVacancy(root, vacancy({ fetched_at: "2026-11-01T00:00:00Z" })), { id: first.id, status: "unchanged" });
  assert.deepEqual(addVacancy(root, vacancy({ title: "Lead" })), { id: first.id, status: "replaced" });
  assert.equal(readVacancy(root, first.id)?.title, "Lead");
  const other = addVacancy(root, vacancy({ source_url: "https://jobs.example.com/new/2" }));
  assert.notEqual(other.id, first.id);
  const cyrillic = addVacancy(root, vacancy({ source_url: "https://jobs.example.com/3", title: "Разработчик", company: "../.." }));
  assert.ok(isSafeId(cyrillic.id));
  assert.equal(listVacancies(root).length, 3);
  assert.throws(() => addVacancy(root, { title: "x" }), { name: "ContractError" });
  assert.equal(findVacancy(root, ["nowhere", "https://jobs.example.com/none", "https://JOBS.example.com/new/2"]), other.id);
  writeFileSync(join(root, "vacancies", other.id, "vacancy.json"), "{");
  assert.equal(findVacancy(root, ["https://jobs.example.com/new/2"]), null);
});

test("a vacancy from the interface of a job source is treated like one read by a rule", (t) => {
  const { id } = addVacancy(emptyRoot(t), vacancy({ schema_version: "1.1", extracted_by: "api" }));
  assert.match(id, /^sample-works-engineer-/);
  const analysis = { ...(readAnalysis(EXAMPLE_ROOT, PAPERLANE) as VacancyAnalysis), review: null };
  const open = (extracted_by: "rule" | "llm" | "api"): string[] => openVacancyItems(vacancy({ extracted_by }), analysis).map(({ item }) => item);
  assert.deepEqual(open("api"), open("rule"));
  assert.ok(open("llm").includes("extraction") && !open("api").includes("extraction"));

  for (const v of [NIMBUS, PAPERLANE, ORBIT, KESTREL]) {
    const recorded = readAnalysis(EXAMPLE_ROOT, v)?.inputs.find(({ kind }) => kind === "vacancy")?.sha256;
    assert.equal(vacancyHash(readVacancy(EXAMPLE_ROOT, v) as Vacancy), recorded);
  }
});

test("groups: create, rename, share a vacancy, delete", (t) => {
  const root = emptyRoot(t);
  const { id: v } = addVacancy(root, vacancy());
  const first = createGroup(root, "  Senior  Developer: AI first ");
  assert.equal(first.id, "senior-developer-ai-first");
  assert.equal(first.name, "Senior Developer: AI first");
  assert.equal(first.vacancy_ids, null);
  assert.equal(createGroup(root, "Senior Developer AI first").id, "senior-developer-ai-first-2");
  assert.equal(createGroup(root, "CON").id, "con-2");
  assert.equal(createGroup(root, "Разработчик").id, "group");
  assert.throws(() => createGroup(root, " "), { code: "invalid_name" });

  addToGroup(root, first.id, [v, v]);
  addToGroup(root, first.id, [v]);
  addToGroup(root, "group", [v]);
  assert.deepEqual(readGroup(root, first.id)?.vacancy_ids, [v]);
  assert.throws(() => addToGroup(root, first.id, ["missing"]), { code: "not_found" });

  assert.equal(renameGroup(root, first.id, "Other").id, first.id);
  assert.deepEqual(listGroups(root).map(({ group }) => group?.name), ["CON", "Other", "Разработчик", "Senior Developer AI first"].sort((a, b) => a.localeCompare(b, "en")));
  deleteGroup(root, first.id);
  assert.equal(readGroup(root, first.id), null);
  assert.throws(() => deleteGroup(root, first.id), { code: "not_found" });
  assert.deepEqual(listVacancies(root), [v]);
  assert.deepEqual(readGroup(root, "group")?.vacancy_ids, [v]);
  assert.equal(removeFromGroup(root, "group", [v]).vacancy_ids, null);
  assert.throws(() => removeFromGroup(root, "group", [v]), { code: "not_found" });
});

test("three vacancies go through every step; a fourth makes the CV stale", (t) => {
  const root = emptyRoot(t);
  mkdirSync(join(root, "profile"));
  writeFileSync(join(root, "profile", "profile.json"), readFileSync(join(EXAMPLE_ROOT, "profile", "profile.json")));
  const { id } = createGroup(root, "Senior Frontend, shops");
  assert.throws(() => saveRequirements(root, id, MERGE), { code: "not_ready" });
  for (const v of [NIMBUS, PAPERLANE, ORBIT, KESTREL]) {
    assert.equal(addVacancy(root, readVacancy(EXAMPLE_ROOT, v)).id, v);
    if (v !== KESTREL) addToGroup(root, id, [v]);
    if (v === ORBIT) assert.throws(() => saveRequirements(root, id, MERGE), { code: "not_ready" });
    saveAnalysis(root, v, draftOf(v));
  }

  const merged = saveRequirements(root, id, MERGE);
  assert.deepEqual(
    merged.requirements.map((r) => [r.id, r.vacancy_count, r.must_have_count, r.priority]),
    [
      ["mreq-typescript", 3, 3, "must_have"],
      ["mreq-english", 2, 2, "must_have"],
      ["mreq-ab-testing", 2, 1, "must_have"],
      ["mreq-browser-tests", 2, 1, "must_have"],
      ["mreq-graphql", 2, 0, "nice_to_have"],
      ["mreq-component-library", 1, 1, "must_have"],
      ["mreq-kubernetes", 1, 0, "nice_to_have"],
    ],
  );
  assert.deepEqual(merged.languages, [{ name: "English", level: "C1", vacancy_ids: [ORBIT, NIMBUS] }]);
  assert.deepEqual(merged.market_types?.map(({ value }) => value), ["B2B", "B2C"]);
  assert.equal(merged.technical_role, true);

  saveMatch(root, id, MATCH);
  assert.throws(() => saveCv(root, id, CV), /confirmation\.json is missing/);
  confirmGroup(root, id, [], { rest: true });
  assert.throws(() => saveCv(root, id, CV), /wait for the candidate's answer/);
  assert.throws(() => answerVacancy(root, ORBIT, [], { rest: true }), /must give one/);
  answerVacancy(root, ORBIT, [{ item: "title", decision: "corrected", value: "Frontend Engineer" }], { rest: true });
  answerVacancy(root, NIMBUS, [], { rest: true });
  assert.throws(() => answerVacancy(root, PAPERLANE, [], { rest: true }), /extraction/);
  answerVacancy(root, PAPERLANE, [{ item: "extraction", decision: "confirmed" }], { rest: true });
  // The title is part of the reading, so the merge is counted again. Nothing changes in it, and nothing is asked again.
  assert.equal(groupStatus(root, id).requirements.state, "stale");
  refreshRequirements(root, id);
  saveCv(root, id, CV);
  const status = groupStatus(root, id);
  assert.deepEqual([status.requirements.state, status.match.state, status.confirmation.state, status.cv.state], Array(4).fill("current"));
  assert.deepEqual(readCv(root, id)?.sources.map((s) => s.vacancy_id), [NIMBUS, PAPERLANE, ORBIT]);

  addToGroup(root, id, [KESTREL]);
  const stale = groupStatus(root, id);
  assert.equal(stale.cv.state, "stale");
  assert.ok(stale.cv.reasons.includes("the list of vacancies of the group changed"));
  assert.ok(stale.requirements.reasons.includes(`the analysis of "${KESTREL}" is new`));
  assert.ok(existsSync(join(root, "groups", id, "cv.json")));

  const four = saveRequirements(root, id, mergeOfFour());
  const tests = four.requirements.find((r) => r.id === "mreq-browser-tests");
  assert.deepEqual([tests?.vacancy_count, tests?.must_have_count, tests?.priority], [3, 1, "nice_to_have"]);
  removeFromGroup(root, id, [KESTREL]);
  refreshRequirements(root, id);
  assert.equal(groupStatus(root, id).cv.state, "current");
});

test("a vacancy counts once and is must-have when one of its members is", (t) => {
  const root = exampleRoot(t);
  const merge: Loose = structuredClone(MERGE);
  const at = (id: string): number => merge.requirements.findIndex((r: Loose) => r.id === id);
  const [english] = merge.requirements.splice(at("mreq-english"), 1);
  merge.requirements[at("mreq-browser-tests")].members.push(...english.members);
  const result = saveRequirements(root, GROUP, merge).requirements.find((r) => r.id === "mreq-browser-tests");
  assert.deepEqual([result?.vacancy_count, result?.must_have_count], [3, 3]);
});

test("a merge with broken references lists all of them and writes nothing", (t) => {
  const root = exampleRoot(t);
  const before = readRequirements(root, GROUP);
  const merge: Loose = structuredClone(MERGE);
  const of = (id: string): Loose => merge.requirements.find((r: Loose) => r.id === `mreq-${id}`);
  of("typescript").members = of("typescript").members.filter((m: Loose) => m.vacancy_id !== ORBIT);
  of("ab-testing").members.push({ vacancy_id: NIMBUS, requirement_id: "req-english" });
  of("browser-tests").members.push({ vacancy_id: KESTREL, requirement_id: "req-playwright" });
  of("kubernetes").members[0].requirement_id = "req-missing";
  merge.problems[1].members.push({ vacancy_id: NIMBUS, problem_id: "prob-conversion" });
  const text = violationsOf(() => saveRequirements(root, GROUP, merge)).join("\n");
  for (const part of [
    `"${ORBIT}/req-typescript" is in no merged requirement`,
    `"${NIMBUS}/req-english" is already in "mreq-english"`,
    `vacancy "${KESTREL}" is not in the group`,
    `unknown requirement "req-missing"`,
    `"${ORBIT}/req-kubernetes" is in no merged requirement`,
    `"${NIMBUS}/prob-conversion" is already in "mprob-conversion"`,
  ]) {
    assert.ok(text.includes(part), `${part} is not in\n${text}`);
  }
  assert.deepEqual(readRequirements(root, GROUP), before);
});

test("what makes a CV stale and what does not", (t) => {
  const root = exampleRoot(t);
  const state = (): string => groupStatus(root, GROUP).cv.state;
  assert.equal(state(), "current");
  renameGroup(root, GROUP, "Another name");
  const source = readVacancy(root, NIMBUS) as Loose;
  addVacancy(root, { ...source, fetched_at: "2026-12-01T00:00:00Z" });
  answerVacancy(root, NIMBUS, [{ item: "company", decision: "corrected", value: "Nimbus" }]);
  assert.equal(state(), "current");

  const path = join(root, "profile", "profile.json");
  const text = readFileSync(path, "utf8");
  const profile: Loose = JSON.parse(text);
  profile.meta.updated_at = "2026-12-01T00:00:00Z";
  writeFileSync(path, JSON.stringify(profile));
  assert.equal(state(), "current");
  profile.languages.reverse();
  writeFileSync(path, JSON.stringify(profile));
  assert.deepEqual(groupStatus(root, GROUP).match.reasons, ["the candidate profile changed"]);
  assert.equal(state(), "stale");
  writeFileSync(path, text);
  assert.equal(state(), "current");

  assert.equal(addVacancy(root, { ...source, description: `${source.description}\n\nNew line.` }).status, "replaced");
  const status = groupStatus(root, GROUP);
  assert.deepEqual([status.analyses[0]?.state, status.requirements.state, status.match.state, status.cv.state], Array(4).fill("stale"));
  assert.throws(() => refreshRequirements(root, GROUP), { code: "not_ready" });
});

test("a result made from inputs that changed since is refused", (t) => {
  const root = exampleRoot(t);
  const expectedInputs = stepInputs(root, "match", GROUP);
  saveMatch(root, GROUP, MATCH, { expectedInputs });
  const path = join(root, "profile", "profile.json");
  const profile: Loose = JSON.parse(readFileSync(path, "utf8"));
  profile.hobbies = null;
  writeFileSync(path, JSON.stringify(profile));
  assert.throws(() => saveMatch(root, GROUP, MATCH, { expectedInputs }), /changed while the step ran.*candidate profile changed/);
});

test("answers about a vacancy survive a new analysis", (t) => {
  const root = exampleRoot(t);
  answerVacancy(root, NIMBUS, [
    { item: "industry", decision: "corrected", value: "Outdoor retail" },
    { item: "market_types", decision: "corrected", value: ["B2C", "B2B"] },
    { item: "requirements/req-browser-tests", decision: "corrected", value: "must_have" },
    { item: "ai_role", decision: "corrected", value: true },
  ]);
  const again = saveAnalysis(root, NIMBUS, draftOf(NIMBUS));
  assert.equal(again.industry?.value, "Outdoor retail");
  assert.equal(again.industry?.origin.kind, "candidate");
  assert.deepEqual(again.market_types?.value, ["B2C", "B2B"]);
  assert.equal(again.ai_role, true);
  const tests = again.requirements.find((r) => r.id === "req-browser-tests");
  assert.deepEqual([tests?.priority, tests?.priority_source], ["must_have", "candidate"]);
  assert.equal(again.problems?.[0]?.origin.kind, "agent_confirmed");

  const without = draftOf(NIMBUS);
  without.problems = null;
  assert.match(violationsOf(() => saveAnalysis(root, NIMBUS, without)).join(), /"prob-conversion" was answered by the candidate/);

  answerVacancy(root, NIMBUS, [{ item: "problems/prob-conversion", decision: "skipped" }]);
  assert.equal(readAnalysis(root, NIMBUS)?.problems, null);
  assert.equal(saveAnalysis(root, NIMBUS, draftOf(NIMBUS)).problems, null);
});

test("a new text from the LLM fallback is confirmed again", (t) => {
  const root = exampleRoot(t);
  const source = readVacancy(root, PAPERLANE) as Loose;
  addVacancy(root, { ...source, description: `${source.description} Apply soon.` });
  assert.throws(() => answerVacancy(root, PAPERLANE, []), { code: "not_ready" });
  saveAnalysis(root, PAPERLANE, draftOf(PAPERLANE));
  assert.deepEqual(openItems(root, GROUP).vacancies, [
    { vacancy_id: PAPERLANE, items: [{ item: "extraction", reason: "extraction", value: null, page_value: null, required: true }] },
  ]);
});

test("wrong answers are all listed", (t) => {
  const root = exampleRoot(t);
  const vacancyAnswers = violationsOf(() =>
    answerVacancy(root, NIMBUS, [
      { item: "title", decision: "skipped" },
      { item: "problems/prob-missing", decision: "confirmed" },
      { item: "requirements/req-english", decision: "corrected", value: "maybe" },
      { item: "industry", decision: "confirmed", value: "Banking" },
    ]),
  );
  assert.equal(vacancyAnswers.length, 4, vacancyAnswers.join("\n"));
  const groupAnswers = violationsOf(() =>
    confirmGroup(root, GROUP, [
      { item: "target_title", decision: "skipped" },
      { item: "requirements/mreq-missing", decision: "confirmed" },
      { item: "seniority", decision: "corrected" },
    ]),
  );
  assert.equal(groupAnswers.length, 3, groupAnswers.join("\n"));
  assert.throws(() => confirmGroup(root, GROUP, { item: "seniority" } as Loose), { name: "ContractError" });
});

test("only new and changed items of a group are asked again", (t) => {
  const root = exampleRoot(t);
  assert.deepEqual(openItems(root, GROUP), { vacancies: [], group: [] });
  addToGroup(root, GROUP, [KESTREL]);
  saveRequirements(root, GROUP, mergeOfFour());
  assert.throws(() => saveMatch(root, GROUP, matchOfFour(), { afterAnswers: true }), /No rerun without a question is allowed/);
  saveMatch(root, GROUP, matchOfFour());
  assert.deepEqual(
    openItems(root, GROUP).group?.map(({ item, reason }) => `${item} ${reason}`),
    ["requirements/mreq-typescript changed", "requirements/mreq-browser-tests changed", "requirements/mreq-accessibility new"],
  );
});

test("a rerun with the candidate's answers asks nothing again", (t) => {
  const root = exampleRoot(t);
  confirmGroup(root, GROUP, [
    { item: "requirements/mreq-kubernetes", decision: "corrected", answer: "I ran a small cluster at Example Corp." },
    { item: "target_title", decision: "corrected", answer: "Frontend Engineer" },
    { item: "seniority", decision: "skipped" },
  ]);
  assert.equal(readRequirements(root, GROUP)?.target_title, "Frontend Engineer");
  // The model proposes its own title again; the candidate's answer wins.
  const merged = saveRequirements(root, GROUP, MERGE);
  assert.deepEqual([merged.target_title, merged.seniority], ["Frontend Engineer", null]);
  assert.deepEqual(openItems(root, GROUP).group?.map(({ reason }) => reason), ["correction"]);

  assert.equal(groupStatus(root, GROUP).cv.state, "stale");
  const match: Loose = structuredClone(MATCH);
  assert.throws(() => saveMatch(root, GROUP, match, { afterAnswers: true }), /"mreq-kubernetes" was corrected by the candidate/);
  Object.assign(match.matches.find((m: Loose) => m.requirement_id === "mreq-kubernetes"), {
    status: "partial",
    units: ["job-example-corp"],
    missing: "Only a small cluster.",
    question: null,
  });
  saveMatch(root, GROUP, match, { afterAnswers: true });
  assert.deepEqual(openItems(root, GROUP).group, []);
  const entry = readConfirmation(root, GROUP)?.items?.find(({ item }) => item === "requirements/mreq-kubernetes");
  assert.deepEqual([entry?.via, entry?.decision], ["rerun", "corrected"]);
  saveCv(root, GROUP, CV);
});

test("a changed proposal is not confirmed by a rerun", (t) => {
  const root = exampleRoot(t);
  confirmGroup(root, GROUP, [{ item: "seniority", decision: "confirmed" }]);
  saveRequirements(root, GROUP, { ...MERGE, target_title: "Principal Engineer" });
  saveMatch(root, GROUP, MATCH, { afterAnswers: true });
  assert.deepEqual(openItems(root, GROUP).group, [
    { item: "target_title", reason: "changed", value: "Principal Engineer", required: true },
  ]);
});

test("a new CV moves the previous one to the history, a revision does not", (t) => {
  const root = exampleRoot(t);
  const dir = join(root, "groups", GROUP);
  writeFileSync(join(dir, "CV.pdf"), "pdf");
  writeFileSync(join(dir, "report.json"), "{}");
  const edited: Loose = structuredClone(CV);
  edited.summary[0].text = "Frontend engineer.";
  saveCv(root, GROUP, edited, { revision: true });
  assert.deepEqual(listHistory(root, GROUP), []);
  assert.equal(readCv(root, GROUP)?.summary[0]?.text, "Frontend engineer.");

  edited.summary[0].units = ["ach-missing"];
  assert.throws(() => saveCv(root, GROUP, edited), { name: "ContractError" });
  assert.deepEqual(listHistory(root, GROUP), [], "an invalid CV replaces nothing");

  const now = new Date("2026-10-24T10:00:00.000Z");
  saveCv(root, GROUP, CV, { now });
  assert.deepEqual(listHistory(root, GROUP), ["2026-10-24T10-00-00-000Z"]);
  assert.deepEqual(readdirSync(join(dir, "history", "2026-10-24T10-00-00-000Z")).sort(), ["CV.pdf", "cv.json", "report.json"]);
  assert.ok(!existsSync(join(dir, "CV.pdf")) && !existsSync(join(dir, "report.json")));
  saveCv(root, GROUP, CV, { now });
  assert.equal(listHistory(root, GROUP).length, 2);
  const left = readdirSync(root, { recursive: true }).filter((name) => String(name).endsWith(".tmp"));
  assert.deepEqual(left, []);
});

test("a file that breaks its contract is named", (t) => {
  const root = exampleRoot(t);
  const path = join(root, "groups", GROUP, "group.json");
  writeFileSync(path, "{");
  assert.throws(() => readGroup(root, GROUP), (error: Error) => error.message.includes(path));
  writeFileSync(path, "{}");
  assert.throws(() => readGroup(root, GROUP), (error: Error) => error.message.includes(path) && /missing key "name"/.test(error.message));
});

/** Changes the profile file of a data root. */
function editProfile(root: string, change: (profile: Loose) => void): void {
  const path = join(root, "profile", "profile.json");
  const profile: Loose = JSON.parse(readFileSync(path, "utf8"));
  change(profile);
  writeFileSync(path, JSON.stringify(profile));
}

function replaceText(root: string, id: string, change: (text: string) => string): void {
  const source = readVacancy(root, id) as Loose;
  assert.equal(addVacancy(root, { ...source, description: change(source.description) }).status, "replaced");
}

const reviewOf = (root: string, id: string, item: string): Loose => readAnalysis(root, id)?.review?.find((entry) => entry.item === item);

test("review 1: with nothing open the confirmation is current", (t) => {
  const root = exampleRoot(t);
  replaceText(root, NIMBUS, (text) => `${text}\n\nApply by Friday.`);
  saveAnalysis(root, NIMBUS, draftOf(NIMBUS));
  refreshRequirements(root, GROUP);
  saveMatch(root, GROUP, MATCH);
  assert.deepEqual(openItems(root, GROUP), { vacancies: [], group: [] });
  assert.equal(groupStatus(root, GROUP).confirmation.state, "current");
  confirmGroup(root, GROUP, [], { rest: true });
  saveCv(root, GROUP, CV);
  assert.equal(groupStatus(root, GROUP).cv.state, "current");
});

test("review 1: a removed vacancy with requirements of its own leaves nothing to confirm", (t) => {
  const root = exampleRoot(t);
  const { id } = addVacancy(root, vacancy({ description: "Cobol required." }));
  const reading: Loose = draftOf(KESTREL);
  const requirement = { id: "req-cobol", text: "Cobol", kind: "skill", priority: "must_have", priority_source: "stated", quote: "Cobol required" };
  saveAnalysis(root, id, {
    ...reading,
    seniority: null,
    company_context: null,
    industry: null,
    requirements: [requirement],
    keywords: [{ term: "Cobol", requirements: ["req-cobol"] }],
  });
  addToGroup(root, GROUP, [id]);
  const merge: Loose = structuredClone(MERGE);
  merge.requirements.push({ id: "mreq-cobol", text: "Cobol", kind: "skill", members: [{ vacancy_id: id, requirement_id: "req-cobol" }] });
  saveRequirements(root, GROUP, merge);
  const match: Loose = structuredClone(MATCH);
  match.matches.push({ requirement_id: "mreq-cobol", status: "gap", units: null, missing: null, question: null });
  saveMatch(root, GROUP, match);
  confirmGroup(root, GROUP, [], { rest: true });
  removeFromGroup(root, GROUP, [id]);
  refreshRequirements(root, GROUP);
  saveMatch(root, GROUP, MATCH);
  assert.equal(groupStatus(root, GROUP).confirmation.state, "current");
  saveCv(root, GROUP, CV);
});

test("review 2: a rerun confirms nothing the candidate has not seen", (t) => {
  const root = exampleRoot(t);
  rmSync(join(root, "groups", GROUP, "confirmation.json"));
  const partly = confirmGroup(
    root,
    GROUP,
    ["target_title", "seniority", "problems/mprob-conversion", "problems/mprob-migration"].map((item) => ({ item, decision: "confirmed" })),
  );
  assert.equal(partly.rerun_allowed, false);
  assert.throws(() => saveMatch(root, GROUP, MATCH, { afterAnswers: true }), { code: "not_ready" });
  assert.equal(openItems(root, GROUP).group?.length, 7);
  assert.equal(confirmGroup(root, GROUP, [], { rest: true }).rerun_allowed, true);
});

test("review 2: only the one rerun after the answers carries the confirmation", (t) => {
  const root = exampleRoot(t);
  confirmGroup(root, GROUP, [{ item: "seniority", decision: "confirmed" }]);
  saveMatch(root, GROUP, MATCH, { afterAnswers: true });
  editProfile(root, (profile) => (profile.languages = null));
  const match: Loose = structuredClone(MATCH);
  Object.assign(match.matches.find((m: Loose) => m.requirement_id === "mreq-english"), { status: "gap", units: null });
  assert.throws(() => saveMatch(root, GROUP, match, { afterAnswers: true }), { code: "not_ready" });
  saveMatch(root, GROUP, match);
  assert.deepEqual(openItems(root, GROUP).group?.map(({ item, reason }) => `${item} ${reason}`), ["requirements/mreq-english changed"]);
  // Confirming when nothing is open gives no new permission.
  confirmGroup(root, GROUP, [], { rest: true });
  saveMatch(root, GROUP, match);
  assert.equal(confirmGroup(root, GROUP, [], { rest: true }).rerun_allowed, false);
});

test("review 2: a saved CV ends the permission for a rerun", (t) => {
  const root = exampleRoot(t);
  rmSync(join(root, "groups", GROUP, "confirmation.json"));
  assert.equal(confirmGroup(root, GROUP, [], { rest: true }).rerun_allowed, true);
  saveCv(root, GROUP, CV);
  assert.equal(readConfirmation(root, GROUP)?.rerun_allowed, false);
  assert.equal(groupStatus(root, GROUP).cv.state, "current");
  editProfile(root, (profile) => (profile.languages = null));
  const match: Loose = structuredClone(MATCH);
  Object.assign(match.matches.find((m: Loose) => m.requirement_id === "mreq-english"), { status: "gap", units: null });
  assert.throws(() => saveMatch(root, GROUP, match, { afterAnswers: true }), { code: "not_ready" });
});

test("review 2: a requirement read after the answers is not carried", (t) => {
  const root = exampleRoot(t);
  confirmGroup(root, GROUP, [{ item: "seniority", decision: "confirmed" }]);
  const reading = draftOf(NIMBUS);
  reading.requirements.push({ ...reading.requirements[0], id: "req-extra", text: "Extra" });
  saveAnalysis(root, NIMBUS, reading);
  const merge: Loose = structuredClone(MERGE);
  merge.requirements.find((r: Loose) => r.id === "mreq-typescript").members.push({ vacancy_id: NIMBUS, requirement_id: "req-extra" });
  saveRequirements(root, GROUP, merge);
  assert.throws(() => saveMatch(root, GROUP, MATCH, { afterAnswers: true }), /not the one the candidate confirmed/);
});

test("review 3: a skipped problem leaves the merge and can be answered later", (t) => {
  const root = exampleRoot(t);
  answerVacancy(root, PAPERLANE, [{ item: "problems/prob-migration", decision: "skipped" }]);
  assert.deepEqual(refreshRequirements(root, GROUP).problems?.map(({ id }) => id), ["mprob-conversion"]);
  answerVacancy(root, PAPERLANE, [{ item: "problems/prob-migration", decision: "confirmed" }]);
  const [problem] = readAnalysis(root, PAPERLANE)?.problems ?? [];
  assert.deepEqual([problem?.text, problem?.origin.kind], ["The move to the new frontend must not break the shop.", "agent_confirmed"]);
  answerVacancy(root, PAPERLANE, [{ item: "industry", decision: "skipped" }]);
  assert.equal(readAnalysis(root, PAPERLANE)?.industry, null);
  answerVacancy(root, PAPERLANE, [{ item: "industry", decision: "confirmed" }]);
  assert.equal(readAnalysis(root, PAPERLANE)?.industry?.value, "E-commerce");
});

test("review 3: skipped items of a group can be answered later", (t) => {
  const root = exampleRoot(t);
  const items = ["seniority", "problems/mprob-conversion"];
  confirmGroup(root, GROUP, items.map((item) => ({ item, decision: "skipped" })));
  assert.deepEqual([readRequirements(root, GROUP)?.seniority, readRequirements(root, GROUP)?.problems?.length], [null, 1]);
  confirmGroup(root, GROUP, [
    { item: "seniority", decision: "confirmed" },
    { item: "problems/mprob-conversion", decision: "corrected", answer: "Many carts are left." },
  ]);
  const { seniority, problems } = readRequirements(root, GROUP) as GroupRequirements;
  assert.equal(seniority, "Senior");
  assert.equal(problems?.find(({ id }) => id === "mprob-conversion")?.text, "Many carts are left.");
  assert.deepEqual(openItems(root, GROUP).group, []);
});

test("review 4: after a replaced text a confirmed value gives way to a new reading", (t) => {
  const root = exampleRoot(t);
  replaceText(root, NIMBUS, (text) => `${text}\n\nWe are a bank now.`);
  const reading = draftOf(NIMBUS);
  reading.industry = { value: "Banking", origin: { kind: "vacancy", quote: "We are a bank now", date: null } };
  reading.market_types.value = ["B2B"];
  const analysis = saveAnalysis(root, NIMBUS, reading);
  assert.equal(analysis.industry?.value, "Banking");
  assert.equal(analysis.market_types?.origin.kind, "proposal");
  // The problem was read the same, so its confirmation holds.
  assert.equal(analysis.problems?.[0]?.origin.kind, "agent_confirmed");
  assert.deepEqual(openItems(root, GROUP).vacancies[0]?.items.map(({ item, reason }) => `${item} ${reason}`), ["market_types proposal"]);
});

test("review 4: a corrected value stays and is asked again when the page states something else", (t) => {
  const root = exampleRoot(t);
  answerVacancy(root, NIMBUS, [
    { item: "title", decision: "corrected", value: "Checkout Engineer" },
    { item: "company", decision: "corrected", value: "Nimbus Ltd" },
  ]);
  const source = readVacancy(root, NIMBUS) as Loose;
  addVacancy(root, { ...source, title: "Principal Frontend Engineer", description: `${source.description}\n\nPrincipal role.` });
  const reading = draftOf(NIMBUS);
  reading.seniority = null;
  reading.keywords = reading.keywords.filter((keyword: Loose) => keyword.requirements);
  assert.equal(saveAnalysis(root, NIMBUS, reading).title?.value, "Checkout Engineer");
  const open = openItems(root, GROUP).vacancies[0]?.items.filter(({ reason }) => reason === "changed");
  // The company is still what the candidate corrected, so it is not asked.
  assert.deepEqual(open, [
    { item: "title", reason: "changed", value: "Checkout Engineer", page_value: "Principal Frontend Engineer", required: false },
  ]);
  answerVacancy(root, NIMBUS, [], { rest: true });
  assert.deepEqual(openItems(root, GROUP).vacancies, []);
  assert.deepEqual([reviewOf(root, NIMBUS, "title").decision, reviewOf(root, NIMBUS, "title").value], ["corrected", "Checkout Engineer"]);
});

const QUESTION = {
  id: "pq-checkout-context",
  unit: "ach-checkout-conversion",
  field: "number_context",
  requirement_id: "mreq-ab-testing",
  period: null,
  question: "What was the conversion before?",
  decision: "skipped",
  answer: null,
} as const;

test("review 5: questions about the profile are recorded and never block the CV", (t) => {
  const root = exampleRoot(t);
  const gap = { ...QUESTION, id: "pq-gap", unit: null, field: "projects", requirement_id: null, period: { start: "2020-10", end: "2021-01" } };
  const file = recordProfileQuestions(root, GROUP, [QUESTION, gap], { now: new Date("2026-10-24T10:00:00Z") });
  assert.deepEqual(file.profile_questions?.map(({ id, decision, date }) => [id, decision, date]), [
    ["pq-graphql-use", "skipped", "2026-10-23"],
    ["pq-checkout-context", "skipped", "2026-10-24"],
    ["pq-gap", "skipped", "2026-10-24"],
  ]);
  assert.equal(file.rerun_allowed, false);
  assert.equal(groupStatus(root, GROUP).cv.state, "current");
  confirmGroup(root, GROUP, [{ item: "seniority", decision: "confirmed" }]);
  assert.equal(readConfirmation(root, GROUP)?.profile_questions?.length, 3);

  const violations = violationsOf(() =>
    recordProfileQuestions(root, GROUP, [
      { ...QUESTION, unit: "ach-missing" },
      { ...QUESTION, id: "pq-b", field: "salary" },
      { ...QUESTION, id: "pq-c", unit: null, field: "contacts", requirement_id: "mreq-missing" },
    ]),
  );
  assert.equal(violations.length, 4, violations.join("\n"));
  assert.throws(() => recordProfileQuestions(root, GROUP, [{ ...QUESTION, decision: "answered" }]), { name: "ContractError" });
});

test("review 5: an answer about the profile allows the rerun that follows it", (t) => {
  const root = exampleRoot(t);
  recordProfileQuestions(root, GROUP, [{ ...QUESTION, decision: "answered", answer: "It was 3%." }]);
  editProfile(root, (profile) => (profile.achievements[0].number_context = "From 3% within three months."));
  saveMatch(root, GROUP, MATCH, { afterAnswers: true });
  assert.equal(groupStatus(root, GROUP).confirmation.state, "current");
});

test("review 5: a question can be recorded before anything is confirmed", (t) => {
  const root = exampleRoot(t);
  rmSync(join(root, "groups", GROUP, "confirmation.json"));
  const file = recordProfileQuestions(root, GROUP, [{ ...QUESTION, decision: "answered", answer: "It was 3%." }]);
  assert.deepEqual([file.items, file.rerun_allowed], [null, false]);
  assert.equal(groupStatus(root, GROUP).confirmation.state, "stale");
});

test("review 6: the order of members, units and vacancies changes nothing", (t) => {
  const root = exampleRoot(t);
  removeFromGroup(root, GROUP, [NIMBUS]);
  addToGroup(root, GROUP, [NIMBUS]);
  const merge: Loose = structuredClone(MERGE);
  for (const requirement of merge.requirements) requirement.members.reverse();
  for (const problem of merge.problems) problem.members.reverse();
  saveRequirements(root, GROUP, merge);
  const match: Loose = structuredClone(MATCH);
  for (const entry of match.matches) entry.units?.reverse();
  saveMatch(root, GROUP, match);
  assert.deepEqual(openItems(root, GROUP).group, []);
  assert.equal(groupStatus(root, GROUP).cv.state, "current");
});

test("review 10: an answer that corrects the match makes the CV stale", (t) => {
  const root = exampleRoot(t);
  confirmGroup(root, GROUP, [{ item: "requirements/mreq-graphql", decision: "corrected", answer: "I used it at Example Corp." }]);
  assert.deepEqual(groupStatus(root, GROUP).cv, { state: "stale", reasons: ["confirmation.json is stale"] });
});

test("review 11: a broken file does not block its repair", (t) => {
  const root = exampleRoot(t);
  const dir = join(root, "groups", GROUP);
  for (const name of ["requirements", "match", "confirmation", "cv"] as const) {
    writeFileSync(join(dir, `${name}.json`), "{");
    assert.equal(groupStatus(root, GROUP)[name].state, "broken", name);
  }
  writeFileSync(join(root, "vacancies", NIMBUS, "analysis.json"), "{}");
  const status = groupStatus(root, GROUP);
  assert.equal(status.analyses[0]?.state, "broken");
  assert.equal(status.cv.state, "broken");

  saveAnalysis(root, NIMBUS, draftOf(NIMBUS));
  answerVacancy(root, NIMBUS, [], { rest: true });
  saveRequirements(root, GROUP, MERGE);
  saveMatch(root, GROUP, MATCH);
  confirmGroup(root, GROUP, [], { rest: true });
  saveCv(root, GROUP, CV);
  assert.equal(groupStatus(root, GROUP).cv.state, "current");
  assert.ok(readdirSync(dir).some((name) => name.startsWith("match.json.broken-")), "the broken file is kept");

  const source = readFileSync(join(EXAMPLE_ROOT, "vacancies", ORBIT, "vacancy.json"), "utf8");
  writeFileSync(join(root, "vacancies", ORBIT, "vacancy.json"), "{");
  assert.equal(groupStatus(root, GROUP).analyses[2]?.state, "stale");
  assert.deepEqual(addVacancy(root, JSON.parse(source)), { id: ORBIT, status: "replaced" });
  assert.equal(groupStatus(root, GROUP).cv.state, "current");

  const other = createGroup(root, "Other");
  writeFileSync(join(dir, "group.json"), "{");
  assert.deepEqual(listGroups(root).map(({ id, group }) => [id, group === null]), [
    [other.id, false],
    [GROUP, true],
  ]);
  deleteGroup(root, GROUP);
  assert.equal(listGroups(root).length, 1);
});

test("review 11: the answers in a broken analysis are saved when they can be read", (t) => {
  const root = exampleRoot(t);
  answerVacancy(root, NIMBUS, [{ item: "company", decision: "corrected", value: "Nimbus Ltd" }]);
  const path = join(root, "vacancies", NIMBUS, "analysis.json");
  const analysis: Loose = JSON.parse(readFileSync(path, "utf8"));
  analysis.keywords = "none";
  writeFileSync(path, JSON.stringify(analysis));
  assert.equal(saveAnalysis(root, NIMBUS, draftOf(NIMBUS)).company?.value, "Nimbus Ltd");
});

test("review 15: a byte order mark is accepted", (t) => {
  const root = exampleRoot(t);
  const path = join(root, "groups", GROUP, "group.json");
  writeFileSync(path, `\uFEFF${readFileSync(path, "utf8")}`);
  assert.equal(readGroup(root, GROUP)?.id, GROUP);
});

test("left over: a new reading of the same text updates what the page states", (t) => {
  const root = emptyRoot(t);
  const old = vacancy({ title: null, description: "We need a senior person for TypeScript." });
  const { id } = addVacancy(root, old);
  const origin = (quote: string) => ({ kind: "vacancy", quote, date: null });
  const draft = (industry: string | null, quote: string): Loose => ({
    seniority: null,
    company_context: null,
    requirements: [{ id: "req-ts", text: "TypeScript", kind: "skill", priority: "must_have", priority_source: "unmarked", quote: "TypeScript" }],
    responsibilities: null,
    keywords: [{ term: "TypeScript", requirements: ["req-ts"] }],
    areas_of_work: null,
    industry: industry && { value: industry, origin: origin(quote) },
    market_types: null,
    languages: null,
    technical_role: true,
    ai_role: false,
    problems: null,
  });
  saveAnalysis(root, id, draft(null, ""));
  answerVacancy(root, id, [{ item: "industry", decision: "corrected", value: "Shops" }]);
  addVacancy(root, { ...old, description: "A bank for farms. We need TypeScript." });
  const pageValue = (): unknown => readAnalysis(root, id)?.review?.find(({ item }) => item === "industry")?.page_value;
  saveAnalysis(root, id, draft("Banking", "bank"));
  assert.equal(pageValue(), "Banking");
  saveAnalysis(root, id, draft("Farm banking", "A bank for farms"));
  assert.equal(pageValue(), "Farm banking");
  saveAnalysis(root, id, draft("Shops", "bank"));
  assert.equal(pageValue(), null);
  assert.equal(readAnalysis(root, id)?.industry?.value, "Shops");
});

test("left over: a problem that is not in the merge is named, a skipped one is not", (t) => {
  const root = exampleRoot(t);
  const merge = readRequirements(root, GROUP) as GroupRequirements;
  const [problem] = merge.problems ?? assert.fail();
  assert.ok(problem);
  const members = problem.members.map(({ vacancy_id, problem_id }) => `${vacancy_id}/${problem_id}`);
  const left = (): string[] => unplacedProblems(root, GROUP).map(({ vacancy_id, problem_id }) => `${vacancy_id}/${problem_id}`);
  const before = left();
  confirmGroup(root, GROUP, [{ item: `problems/${problem.id}`, decision: "skipped" }]);
  assert.deepEqual(left(), before);
  const other = exampleRoot(t);
  const draft = requirementsDraft(merge);
  saveRequirements(other, GROUP, { ...draft, problems: draft.problems?.filter(({ id }) => id !== problem.id) ?? null });
  for (const member of members) assert.ok(unplacedProblems(other, GROUP).some((p) => `${p.vacancy_id}/${p.problem_id}` === member));
});

test("left over: what a new merge or match changed is said in words", (t) => {
  const root = exampleRoot(t);
  const merge = readRequirements(root, GROUP) as GroupRequirements;
  const match = readMatch(root, GROUP) as GroupMatch;
  assert.deepEqual(requirementChanges(merge, merge), []);
  assert.deepEqual(matchChanges(match, match, merge), []);
  const [first, second] = merge.requirements;
  assert.ok(first && second);
  const next = { ...merge, seniority: "Lead", requirements: [{ ...first, text: "New words" }, ...merge.requirements.slice(2), { ...second, id: "mreq-other" }] };
  assert.deepEqual(requirementChanges(merge, next), [
    `seniority: "${merge.seniority}" -> "Lead"`,
    `requirement ${first.id}: "${first.text}" -> "New words"`,
    `new requirement mreq-other: "${second.text}"`,
    `requirement ${second.id} is gone: "${second.text}"`,
  ]);
  const changed: GroupMatch = structuredClone(match);
  const entry = changed.matches.find(({ requirement_id }) => requirement_id === first.id) ?? assert.fail();
  Object.assign(entry, { status: "gap", units: null, missing: "Everything" });
  const old = match.matches.find(({ requirement_id }) => requirement_id === first.id);
  assert.deepEqual(matchChanges(match, changed, merge), [
    `${first.id} "${first.text}": ${old?.status} -> gap; no longer shown by ${old?.units?.join(", ")}; missing: ${old?.missing ? `"${old.missing}"` : "nothing"} -> "Everything"`,
  ]);
});
