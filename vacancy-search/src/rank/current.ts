// Whether an assessment is still about the vacancy and the candidate of now.
import { createHash } from "node:crypto";
import type { Assessment, CandidateSummary, FoundVacancy } from "../contract/index.ts";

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

export const candidateHash = (candidate: CandidateSummary): string => hashOf(candidate);

/** What has changed since the assessment was made. */
export interface AssessmentChanges {
  vacancy: boolean;
  candidate: boolean;
}

/** Null when the assessment is current. `candidate`: null when there is no profile any more. */
export function changesSince(assessment: Assessment, vacancy: FoundVacancy, candidate: CandidateSummary | null): AssessmentChanges | null {
  return compare(assessment, vacancy, candidate && candidateHash(candidate));
}

export function compare(assessment: Assessment, vacancy: FoundVacancy, candidateSha256: string | null): AssessmentChanges | null {
  const changes = { vacancy: assessment.vacancy_sha256 !== vacancyHash(vacancy), candidate: assessment.candidate_sha256 !== candidateSha256 };
  return changes.vacancy || changes.candidate ? changes : null;
}
