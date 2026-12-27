// Browser logic of the runs page that needs no DOM: URL state, filters, grouping, labels.
import assert from "node:assert/strict";
import { test } from "node:test";
import { extractionLabel, filterRuns, formatState, groupBySite, parseState, ruleLabel, runError } from "./public/runs-view.js";
import type { RunView } from "../../vacancy-reader/src/run-view/index.ts";

function run(id: string, change: Partial<RunView> = {}): RunView {
  return {
    id,
    status: "succeeded",
    url: "https://a.example/",
    link: "https://a.example/",
    site: "a.example",
    createdAt: "2026-10-24T10:00:00.000Z",
    finishedAt: null,
    httpStatus: 200,
    error: null,
    recordedHasRule: true,
    hasRule: true,
    siteHasRule: true,
    extraction: null,
    ...change,
  };
}

const runs = [
  run("4", { site: "b.example", status: "failed", recordedHasRule: null, hasRule: false, siteHasRule: false }),
  run("3"),
  run("2", { site: "b.example", recordedHasRule: false, hasRule: false, siteHasRule: false }),
  run("1", { status: "crashed" }),
];

const ids = (list: RunView[]) => list.map((item) => item.id).join("");

test("the view survives a round trip through the URL", () => {
  for (const search of ["", "?view=flat", "?status=failed,crashed", "?view=flat&status=timeout&rule=none"]) {
    assert.equal(formatState(parseState(search)), search);
  }
});

test("unknown values in the URL are ignored", () => {
  assert.deepEqual(parseState("?view=x&status=nope,failed&rule=x"), { view: "site", statuses: ["failed"], noRule: false });
});

test("filters combine and keep the order", () => {
  assert.equal(ids(filterRuns(runs, parseState(""))), "4321");
  assert.equal(ids(filterRuns(runs, parseState("?status=failed,crashed"))), "41");
  assert.equal(ids(filterRuns(runs, parseState("?rule=none"))), "2");
  assert.equal(ids(filterRuns(runs, parseState("?rule=none&status=failed"))), "");
  assert.equal(ids(filterRuns(runs, parseState("?rule=none&status=succeeded"))), "2");
});

test("groups follow their newest run, runs inside keep the order", () => {
  assert.deepEqual(
    groupBySite(runs).map((group) => [group.site, group.hasRule, ids(group.runs)]),
    [
      ["b.example", false, "42"],
      ["a.example", true, "31"],
    ],
  );
});

test("labels tell the rule, the method and the error", () => {
  const llm = run("1", { hasRule: false, extraction: { status: "failed", method: "llm", error: "no answer" } });
  assert.equal(ruleLabel(llm), "No rule (added since)");
  assert.equal(extractionLabel(llm), "LLM extraction failed");
  assert.equal(runError(llm), "no answer");
  assert.equal(runError(run("1", { error: "timeout\nCall log:\n - x" })), "timeout");
  const noRule = run("1", { extraction: { status: "no_rule", method: null, error: "no rule for a.example" } });
  assert.equal(extractionLabel(noRule), "Not extracted: no rule");
  assert.equal(runError(noRule), null);
});
