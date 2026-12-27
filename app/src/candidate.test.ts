// The summary of the candidate that the CV writer makes is the one the vacancy search reads: neither module can check that alone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { CandidateProfile } from "../../tailor-cv/src/contract/index.ts";
import { candidateSummary } from "../../tailor-cv/src/profile/index.ts";
import { rankVacancies } from "../../vacancy-search/src/rank/index.ts";

test("the ranking accepts the summary of a profile", () => {
  const profile = JSON.parse(readFileSync(new URL("../../tailor-cv/contract/examples/profile.example.json", import.meta.url), "utf8")) as CandidateProfile;
  const now = new Date("2026-12-01T10:00:00.000Z");
  assert.deepEqual(rankVacancies([], candidateSummary(profile, now)).vacancies, []);
  const { search } = profile;
  const empty = { ...profile, skills: null, languages: null, jobs: null, search: { ...search, target_roles: null, apply_locations: null, relocation: null, region: null, work_formats: null, current_city: null } };
  assert.deepEqual(rankVacancies([], candidateSummary(empty, now)).vacancies, []);
});
