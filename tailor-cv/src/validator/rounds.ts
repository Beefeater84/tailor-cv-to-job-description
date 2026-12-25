// What a repair leaves in `report.json`: the rounds used, and what could not be fixed. The report is then about an
// older CV, so the next step is the check again.
import type { CvDraft, CvReport, Declined } from "../contract/index.ts";
import { hashOf, readReport, readUnlessBroken, saveReport } from "../storage/index.ts";
import type { Finding } from "../writer/revision.ts";
import { MAX_ROUNDS } from "./repairs.ts";
import { valueAt } from "./text.ts";

export type RevisionSource = "validator" | "pdf" | "candidate";

export interface FinishedRevision {
  source: RevisionSource;
  findings: Finding[];
  unchanged: { place: string; reason: string }[];
  changed: boolean;
  /** The CV the findings were about. */
  before: CvDraft;
}

/** The places of a finding. */
const placesOf = ({ place, or_at }: Finding): string[] => [place, ...(or_at ?? [])];

export function recordRevision(root: string, groupId: string, { source, findings, unchanged, changed, before }: FinishedRevision): void {
  const report = readUnlessBroken(() => readReport(root, groupId));
  if (!report) return;
  const declined = unchanged.flatMap(({ place, reason }): Declined[] =>
    findings
      .filter((finding) => placesOf(finding).includes(place))
      .map(({ rule }) => ({ by: "writer", rule, place, sha256: hashOf(valueAt(before, place) ?? null), reason })),
  );
  const { rounds } = report;
  // A round that changed nothing would change nothing again.
  const writer = changed ? rounds.writer + 1 : MAX_ROUNDS;
  const next: Record<RevisionSource, CvReport["rounds"]> = {
    validator: { ...rounds, writer },
    // After the PDF the changed texts go through the same check and the same repairs once more.
    pdf: { ...(changed ? { writer: 0, humanizer: 0 } : rounds), after_pdf: rounds.after_pdf + 1 },
    // A wish of the candidate makes a new text: everything is open again.
    candidate: { writer: 0, humanizer: 0, after_pdf: 0 },
  };
  const all = [...(source === "candidate" ? [] : (report.declined ?? [])), ...declined];
  saveReport(root, { ...report, rounds: next[source], edits: null, declined: all.length > 0 ? all : null, ...(source === "candidate" ? { reverted: null } : {}) });
}
