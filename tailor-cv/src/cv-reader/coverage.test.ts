// Coverage report built from a profile, whatever the source: the profile example of the contract stands in for a CV read by an LLM.
// Cases:
// - a block is found, partial or missing by the fields the agent would ask about, with the gaps counted;
// - text of the source that was not placed makes its block partial;
// - the source size is an estimate that names its method.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateProfile } from "../contract/index.ts";
import type { CandidateProfile } from "../contract/index.ts";
import { buildCoverage, estimateSize } from "./index.ts";
import type { BlockCoverage, UnmappedText } from "./index.ts";

const EXAMPLE = await readFile(new URL("../../contract/examples/profile.example.json", import.meta.url), "utf8");

function coverageOf(change: (profile: CandidateProfile) => void, unmapped: UnmappedText[] = []): Record<string, BlockCoverage> {
  const profile = validateProfile(JSON.parse(EXAMPLE));
  change(profile);
  const { blocks } = buildCoverage({
    profile,
    reader: { name: "test", version: "1.0.0" },
    source: {
      id: "src-cv-2026",
      kind: "file",
      location: null,
      read_at: "2026-06-01T10:00:00Z",
      source_updated: null,
      ...estimateSize("text"),
    },
    extractedBy: "llm",
    agent: { model: null, input_tokens: null, output_tokens: null },
    unmapped,
    dropped: [],
    warnings: [],
  });
  return Object.fromEntries(blocks.map((block) => [block.block, block]));
}

test("status and gaps follow the fields of the profile", () => {
  const blocks = coverageOf((profile) => {
    profile.person = { name: "A", title: "B", level: "Senior", origin: profile.person.origin };
    profile.contacts = { phone: null, email: null, linkedin: null, github: null, origin: null };
    profile.hobbies = null;
    for (const [i, job] of (profile.jobs ?? []).entries()) job.industry = i === 0 ? null : "Retail";
  });
  assert.equal(Object.keys(blocks).length, 11);
  assert.deepEqual([blocks["P-01"]?.status, blocks["P-01"]?.extracted_by, blocks["P-01"]?.gaps], ["found", "llm", []]);
  assert.deepEqual([blocks["P-03"]?.status, blocks["P-03"]?.extracted_by], ["missing", null]);
  assert.deepEqual([blocks["P-10"]?.status, blocks["P-10"]?.units], ["missing", 0]);
  assert.equal(blocks["P-06"]?.status, "partial");
  assert.deepEqual(blocks["P-06"]?.gaps.find((gap) => gap.field === "industry")?.missing, 1);
});

test("unplaced text makes a found block partial and leaves a missing one missing", () => {
  const text = { place: "Page 2", reason: "not readable", text: "…" };
  const blocks = coverageOf(
    (profile) => {
      for (const skill of profile.skills ?? []) skill.evidence ??= ["prj-checkout"];
      profile.hobbies = null;
    },
    [
      { block: "P-04", ...text },
      { block: "P-10", ...text },
      { block: null, ...text },
    ],
  );
  assert.deepEqual(blocks["P-04"]?.gaps, []);
  assert.equal(blocks["P-04"]?.status, "partial");
  assert.equal(blocks["P-10"]?.status, "missing");
});

test("the size is an estimate with its method", () => {
  const size = estimateSize("123456789");
  assert.deepEqual([size.characters, size.estimated_tokens], [9, 3]);
  assert.match(size.estimated_tokens_method, /characters \/ 4/);
});
