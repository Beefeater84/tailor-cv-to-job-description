// What the CV shows of each vacancy.
// Cases:
// - a requirement counts for the vacancies that ask for it, with the priority each of them gives it;
// - what no text answers is hidden, what the profile does not have is a gap, also when a text names it;
// - a partial match is counted apart; an education entry answers through its unit; a work condition is not counted;
// - cv:report prints the counts and the reasons.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvReport } from "../commands/cv-report.ts";
import { readAnalysis, readCv, readGroup, readMatch, readRequirements } from "../storage/index.ts";
import { EXAMPLE_ROOT, GROUP } from "../storage/testing.ts";
import type { Loose } from "../storage/testing.ts";
import { coverageOf } from "./coverage.ts";

const vacancy = (id: string, requirements: [string, string][]): Loose => ({ vacancy_id: id, requirements: requirements.map(([own, priority]) => ({ id: own, priority })) });
const merged = (id: string, kind: string, ...members: [string, string][]): Loose => ({ id, text: id, kind, members: members.map(([vacancy_id, requirement_id]) => ({ vacancy_id, requirement_id })) });

test("the CV is counted against each vacancy", () => {
  const cv: Loose = {
    header: { title: { text: "Engineer", units: ["person"], requirements: null } },
    summary: [],
    skills: [{ text: "React", units: ["skill-react"], requirements: ["react", "go", "data"] }],
    education: [{ unit: "education/qualifications/0" }],
  };
  const requirements: Loose = {
    requirements: [
      merged("react", "skill", ["a", "r1"], ["b", "r1"]),
      merged("data", "skill", ["a", "r2"]),
      merged("sql", "skill", ["a", "r3"]),
      merged("go", "skill", ["b", "r2"]),
      merged("degree", "education", ["b", "r3"]),
      merged("onsite", "work_condition", ["b", "r4"]),
    ],
  };
  const match: Loose = {
    matches: [
      { requirement_id: "react", status: "covered", units: ["skill-react"], missing: null },
      { requirement_id: "data", status: "partial", units: ["skill-react"], missing: "No size." },
      { requirement_id: "sql", status: "covered", units: ["skill-sql"], missing: null },
      { requirement_id: "go", status: "gap", units: null, missing: "No Go." },
      { requirement_id: "degree", status: "covered", units: ["education/qualifications/0"], missing: null },
      { requirement_id: "onsite", status: "covered", units: ["search"], missing: null },
    ],
  };
  const analyses = [
    vacancy("a", [["r1", "must_have"], ["r2", "must_have"], ["r3", "nice_to_have"]]),
    vacancy("b", [["r1", "nice_to_have"], ["r2", "must_have"], ["r3", "must_have"], ["r4", "must_have"]]),
  ];
  const coverage = coverageOf(cv, requirements, match, analyses);
  assert.deepEqual(coverage.vacancies, [
    { vacancy_id: "a", counts: { must_have: { shown: 1, partial: 1, total: 2 }, nice_to_have: { shown: 0, partial: 0, total: 1 } } },
    { vacancy_id: "b", counts: { must_have: { shown: 1, partial: 0, total: 2 }, nice_to_have: { shown: 1, partial: 0, total: 1 } } },
  ]);
  assert.deepEqual(coverage.requirements.map(({ requirement, shown }) => [requirement.id, shown]), [["react", "shown"], ["data", "partial"], ["sql", "hidden"], ["go", "gap"], ["degree", "shown"]]);
  assert.deepEqual(coverage.conditions.map(({ requirement }) => requirement.id), ["onsite"]);
});

test("cv:report prints what the CV shows of each vacancy", async (t) => {
  // The command only reads, and a copy for tests comes without the report.
  const root = EXAMPLE_ROOT;
  const log = t.mock.method(console, "log", () => {});
  assert.equal(await cvReport.run([GROUP, "--data", root]), 0);
  const printed = log.mock.calls.map(({ arguments: [line] }) => String(line)).join("\n");
  const [cv, requirements, match] = [readCv(root, GROUP), readRequirements(root, GROUP), readMatch(root, GROUP)];
  assert.ok(cv && requirements && match);
  const ids = readGroup(root, GROUP)?.vacancy_ids ?? [];
  const coverage = coverageOf(cv, requirements, match, ids.flatMap((id) => readAnalysis(root, id) ?? []));
  assert.equal(coverage.vacancies.length, ids.length);
  assert.equal(printed.match(/^- .+: must-have .+, nice-to-have .+$/gm)?.length, ids.length, printed);
  for (const { requirement, shown } of coverage.requirements) {
    if (shown === "gap") assert.ok(printed.includes(`- ${requirement.text} (`) && printed.includes("not in the profile"), printed);
  }
});
