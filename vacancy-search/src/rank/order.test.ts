// The final order of the found vacancies.
// Cases:
// - a current assessment decides, also against the estimate; an outdated one only lowers; one judged poor is below unread good and possible ones;
// - in one band the better known first, among the poor ones last; then the score; without a candidate the given order.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FitBand } from "../contract/index.ts";
import { example } from "../storage/testing.ts";
import { bandOf, inFinalOrder } from "./index.ts";
import type { QuickFit, RankedGroupVacancy } from "./index.ts";

const CHANGED = { vacancy: false, candidate: true };

function ranked(id: string, band: FitBand | null, score = 0.5, said: FitBand | null = null, outdated: RankedGroupVacancy["outdated"] = null): RankedGroupVacancy {
  return { found_vacancy_id: id, mark: "new", similarity: null, same_as: null, fit: band && ({ band, score } as QuickFit), assessment: said && { ...example("assessment"), found_vacancy_id: id, fit: said }, outdated };
}
const order = (...vacancies: RankedGroupVacancy[]): string[] => inFinalOrder(vacancies).map(({ found_vacancy_id }) => found_vacancy_id);

test("what a model said decides while it is current, and only lowers when it is outdated", () => {
  assert.equal(bandOf(ranked("a", "poor", 0, "good")), "good");
  assert.equal(bandOf(ranked("a", "good", 1, "poor")), "poor");
  assert.equal(bandOf(ranked("a", "good", 1, "poor", CHANGED)), "poor");
  assert.equal(bandOf(ranked("a", "possible", 1, "good", CHANGED)), "possible");
  assert.equal(bandOf(ranked("a", "good")), "good");
  assert.equal(bandOf(ranked("a", null, 0, "good", CHANGED)), null);
});

test("the final order", () => {
  assert.deepEqual(
    order(
      ranked("poor-read", "good", 1, "poor"),
      ranked("poor-read-before", "good", 1, "poor", CHANGED),
      ranked("poor-unread", "poor", 0.1),
      ranked("possible-unread", "possible", 0.2),
      ranked("good-unread", "good", 0.6),
      ranked("good-unread-better", "good", 0.9),
      ranked("good-read-before", "good", 0.7, "good", CHANGED),
      ranked("good-read", "possible", 0.3, "good"),
    ),
    ["good-read", "good-read-before", "good-unread-better", "good-unread", "possible-unread", "poor-unread", "poor-read-before", "poor-read"],
  );
  assert.deepEqual(order(ranked("b", null), ranked("a", null, 0, "good", CHANGED), ranked("c", null)), ["b", "a", "c"]);
});
