// What a repair leaves in `report.json`: the rounds used, and what could not be fixed. The report is then about an
// older CV, so the next step is the check again.
import type { CvDraft, CvReport, Declined } from "../contract/index.ts";
import { hashOf, readReport, readUnlessBroken, saveReport } from "../storage/index.ts";
import { findingsOf } from "../writer/revision.ts";
import type { Finding, Unchanged } from "../writer/revision.ts";
import { MAX_ROUNDS } from "./repairs.ts";
import { valueAt } from "./text.ts";

export type RevisionSource = "validator" | "pdf" | "candidate";

export interface FinishedRevision {
  source: RevisionSource;
  findings: Finding[];
  unchanged: Unchanged[];
  changed: boolean;
  /** The CV the findings were about. */
  before: CvDraft;
}

export function recordRevision(root: string, groupId: string, { source, findings, unchanged, changed, before }: FinishedRevision): void {
  const report = readUnlessBroken(() => readReport(root, groupId));
  if (!report) return;
  const declined = unchanged.flatMap(({ place, reason, id }): Declined[] =>
    findingsOf(findings, { place, id })
      .map(({ rule, check }) => ({ by: "writer", rule, check: check ?? null, place, sha256: hashOf(valueAt(before, place) ?? null), reason })),
  );
  const { rounds } = report;
  // A round that changed nothing would change nothing again.
  const writer = changed ? rounds.writer + 1 : MAX_ROUNDS;
  const next: Record<RevisionSource, CvReport["rounds"]> = {
    validator: { ...rounds, writer },
    // After the PDF the changed texts go through the same check and the same repairs once more.
    pdf: { ...(changed ? { writer: 0, humanizer: 0 } : rounds), after_pdf: rounds.after_pdf + 1 },
    // A wish of the candidate makes a new text: everything is open again.
    candidate: changed ? { writer: 0, humanizer: 0, after_pdf: 0 } : rounds,
  };
  const renewed = source === "candidate" && changed;
  const all = [...(renewed ? [] : (report.declined ?? [])), ...declined];
  saveReport(root, { ...report, rounds: next[source], edits: changed ? null : report.edits, declined: all.length > 0 ? all : null, ...(renewed ? { reverted: null } : {}) });
}
