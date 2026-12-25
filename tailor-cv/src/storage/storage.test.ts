// The storage of `data/`.
// Cases:
// - ids are safe folder names; a path in place of an id is refused everywhere;
// - a vacancy is identified by its URL: added, unchanged, replaced;
// - groups: same names, rename, a vacancy in several groups, delete keeps the vacancies;
// - the three-vacancy group goes through every step with the right counts; a fourth vacancy makes the CV stale;
// - a merge with broken references lists every violation and writes nothing;
// - what makes results stale and what does not;
// - the candidate's answers: kept by a new analysis, asked again only for new or changed items, carried by a rerun;
// - the CV needs every answer; history keeps the previous CV, a revision does not add to it;
// - no temporary files are left.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cvDraft, matchDraft, requirementsDraft } from "../contract/index.ts";
import type { GroupMatch, GroupRequirements, TailoredCv, VacancyAnalysis } from "../contract/index.ts";
import {
  addToGroup,
  addVacancy,
  answerVacancy,
  confirmGroup,
  createGroup,
  deleteGroup,
  groupStatus,
  isSafeId,
  listGroups,
  listHistory,
  listVacancies,
  openItems,
  readAnalysis,
  readConfirmation,
  readCv,
  readGroup,
  readMatch,
  readRequirements,
  readVacancy,
  refreshRequirements,
  removeFromGroup,
  renameGroup,
  saveAnalysis,
  saveCv,
  saveMatch,
  saveRequirements,
  stepInputs,
} from "./index.ts";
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
  assert.equal(listGroups(root).length, 4);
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
  assert.deepEqual(merged.languages, [{ name: "English", level: "C1", vacancy_ids: [NIMBUS, ORBIT] }]);
  assert.deepEqual(merged.market_types?.map(({ value }) => value), ["B2C", "B2B"]);
  assert.equal(merged.technical_role, true);

  saveMatch(root, id, MATCH);
  assert.throws(() => saveCv(root, id, CV), /confirmation\.json is missing/);
  confirmGroup(root, id, [], { rest: true });
  assert.throws(() => saveCv(root, id, CV), /wait for the candidate's answer/);
  assert.throws(() => answerVacancy(root, ORBIT, [], { rest: true }), /must give one/);
  answerVacancy(root, ORBIT, [{ item: "title", decision: "corrected", value: "Frontend Engineer" }], { rest: true });
  for (const v of [NIMBUS, PAPERLANE]) answerVacancy(root, v, [], { rest: true });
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
  of("typescript").members.pop();
  of("ab-testing").members.push({ vacancy_id: NIMBUS, requirement_id: "req-english" });
  of("browser-tests").members.push({ vacancy_id: KESTREL, requirement_id: "req-playwright" });
  of("kubernetes").members[0].requirement_id = "req-missing";
  merge.problems[1].members.push(merge.problems[0].members[0]);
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
    { vacancy_id: PAPERLANE, items: [{ item: "extraction", reason: "extraction", value: null, required: true }] },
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
  assert.throws(() => saveMatch(root, GROUP, matchOfFour(), { afterAnswers: true }), /not the one the candidate confirmed/);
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

  const match: Loose = structuredClone(MATCH);
  saveMatch(root, GROUP, match, { afterAnswers: true });
  assert.deepEqual(openItems(root, GROUP).group?.map(({ reason }) => reason), ["correction"], "nothing followed the correction");
  Object.assign(match.matches.find((m: Loose) => m.requirement_id === "mreq-kubernetes"), {
    status: "partial",
    units: ["job-example-corp"],
    missing: "Only a small cluster.",
    question: null,
  });
  saveMatch(root, GROUP, match, { afterAnswers: true });
  assert.deepEqual(openItems(root, GROUP).group, []);
  const entry = readConfirmation(root, GROUP)?.items.find(({ item }) => item === "requirements/mreq-kubernetes");
  assert.deepEqual([entry?.via, entry?.decision], ["rerun", "corrected"]);
  saveCv(root, GROUP, CV);
});

test("a changed proposal is not confirmed by a rerun", (t) => {
  const root = exampleRoot(t);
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
