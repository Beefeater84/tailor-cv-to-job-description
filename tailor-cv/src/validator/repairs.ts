// What a checked CV needs next, from its report: back to the writer, the humanizer, the PDF, or nothing (ADR 43,
// "Order of the repairs"). Each loop has an end, so a CV that cannot be repaired ends in the report.
import type { CvDraft, CvReport, Declined, ReportPlace, ReportRule } from "../contract/index.ts";
import { hashOf } from "../storage/inputs.ts";
import type { Finding } from "../writer/revision.ts";
import { valueAt } from "./text.ts";

/** Returns to the writer, and runs of the humanizer, before a PDF and again after the one return from it. */
export const MAX_ROUNDS = 2;

/** One thing the humanizer has to fix; an edit of one of the places is enough. */
export interface StyleProblem {
  rule: string;
  places: string[];
  quote: string | null;
  reason: string;
}

export type Repair =
  | { step: "rewrite"; findings: Finding[]; after_pdf: boolean }
  | { step: "humanize"; problems: StyleProblem[] }
  | { step: "blocked" }
  | { step: "pdf" }
  | { step: "done" };

/**
 * Which check of a rule a place of the report means, when the text alone does not say it: "skill:<id>", or the number
 * in "/summary/2#12%". null for a plain pointer, so that an answer holds when the text moves.
 */
export function checkName(place: string): string | null {
  return place.startsWith("/") ? (/#.*$/.exec(place)?.[0] ?? null) : place;
}

/**
 * Whether somebody has already answered that this place cannot be fixed, and it still has the same content. An answer
 * of the writer is about one check: a skill the profile lacks says nothing about the next one.
 */
export function declinedAt(declined: Declined[], cv: CvDraft, by: Declined["by"], rule: string | null, places: string[], check: string | null = null): Declined | undefined {
  const hashes = places.map((place) => hashOf(valueAt(cv, place) ?? null));
  return declined.find((entry) => entry.by === by && entry.rule === rule && (by === "humanizer" || entry.check === check) && hashes.includes(entry.sha256));
}

const failures = (rules: ReportRule[], keep: (rule: ReportRule, place: ReportPlace) => boolean, result: ReportPlace["result"] = "fail"): { rule: string; place: ReportPlace; at: string[] }[] =>
  rules.flatMap((rule) => (rule.places ?? []).flatMap((place) => (place.result === result && place.at && keep(rule, place) ? [{ rule: rule.rule, place, at: place.at }] : [])));

function finding({ rule, place: { place, quote, reason }, at: [first = "", ...others] }: { rule: string; place: ReportPlace; at: string[] }): Finding {
  const check = checkName(place);
  return { rule, place: first, quote, reason: reason ?? "Fails its check.", ...(others.length > 0 ? { or_at: others } : {}), ...(check !== null ? { check } : {}) };
}

/** The same place and reason once: one missing term can break two rules. */
function unique(findings: Finding[]): Finding[] {
  return findings.filter((entry, i) => findings.findIndex((other) => other.rule === entry.rule && other.place === entry.place && other.reason === entry.reason && other.check === entry.check) === i);
}

export function nextRepair(report: CvReport, cv: CvDraft): Repair {
  const { rounds, rules, page_excess: excess } = report;
  const texts = failures(rules, ({ set }, { checked_by }) => set === "cv" && checked_by !== "pdf");
  // A keyword in another form, unless the writer has answered that the exact one does not fit.
  const partly = failures(rules, ({ set }) => set === "cv", "partial").filter(({ rule, place, at }) => !declinedAt(report.declined ?? [], cv, "writer", rule, at, checkName(place.place)));
  const toWriter = unique([...(report.unbacked ?? []).map(({ place, quote, reason }): Finding => ({ rule: null, place, quote, reason })), ...[...texts, ...partly].map(finding)]);
  // The humanizer is the last to touch the text: what it breaks is taken back, not written again.
  if (toWriter.length > 0 && rounds.writer < MAX_ROUNDS && rounds.humanizer === 0) return { step: "rewrite", findings: toWriter, after_pdf: false };
  if (report.unbacked) return { step: "blocked" };

  const problems = failures(rules, ({ set }) => set === "style").map(({ rule, place, at }): StyleProblem => ({ rule, places: at, quote: place.quote, reason: place.reason ?? "" }));
  const open = problems.filter(({ rule, places }) => !declinedAt(report.declined ?? [], cv, "humanizer", rule, places));
  if (open.length > 0 && rounds.humanizer < MAX_ROUNDS) return { step: "humanize", problems: open };
  if (report.pdf_sha256 === null) return { step: "pdf" };

  const printed = failures(rules, ({ set }, { checked_by }) => set === "cv" && checked_by === "pdf").map(finding);
  if (excess) {
    printed.push({
      rule: "PAGE-LIMIT",
      place: cv.experience ? "/experience" : "/summary",
      quote: null,
      reason: `The printed CV is too long: ${excess.lines} lines (${excess.height_mm} mm) stand after the last allowed page. Shorten texts that end in a nearly empty line, then take out what answers the least wanted requirement.`,
      ...(cv.projects ? { or_at: ["/projects"] } : {}),
    });
  }
  if (printed.length > 0 && rounds.after_pdf === 0) return { step: "rewrite", findings: unique(printed), after_pdf: true };
  return { step: "done" };
}
