// Whether an assessment is still about the vacancy and the candidate of now.
import { createHash } from "node:crypto";
import type { Assessment, FoundVacancy } from "../contract/index.ts";

/** The same for the same values, whatever the order of the keys. */
function hashOf(value: unknown): string {
  const sorted = JSON.stringify(value, (_, child: unknown) =>
    child !== null && typeof child === "object" && !Array.isArray(child) ? Object.fromEntries(Object.entries(child).sort(([a], [b]) => (a < b ? -1 : 1))) : child,
  );
  return createHash("sha256").update(sorted).digest("hex");
}

/** Of what a reader of the vacancy sees and judges: not of its dates and addresses, which change with every search. */
export function vacancyHash({ title, company, description, language, work_format, years_of_experience, postings }: FoundVacancy): string {
  const places = [...new Set(postings.flatMap(({ locations }) => locations?.map(({ text }) => text) ?? []))].sort();
  return hashOf({ title, company: company.name, description, language, work_format, years_of_experience, places });
}

/**
 * Of everything about the candidate that a model is given, whatever its shape. That is more than the summary of the quick
 * fit, so whoever prepares the reading makes this hash, and `rankGroup` compares it.
 */
export const candidateHash = (given: object): string => hashOf(given);

/** What has changed since the assessment was made. */
export interface AssessmentChanges {
  vacancy: boolean;
  candidate: boolean;
}

/** Null when the assessment is current. `candidateSha256`: `candidateHash` of now; null when there is no profile any more. */
export function changesSince(assessment: Assessment, vacancy: FoundVacancy, candidateSha256: string | null): AssessmentChanges | null {
  const changes = { vacancy: assessment.vacancy_sha256 !== vacancyHash(vacancy), candidate: assessment.candidate_sha256 !== candidateSha256 };
  return changes.vacancy || changes.candidate ? changes : null;
}
