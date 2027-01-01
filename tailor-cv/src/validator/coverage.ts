// What the finished CV shows of each vacancy. Counted from the files: nobody has to count or estimate it in a report.
import type { GroupMatch, GroupRequirements, MergedRequirement, Priority, TailoredCv, VacancyAnalysis } from "../contract/index.ts";
import { cvLines } from "./text.ts";

/**
 * shown: a text of the CV answers it. partial: the same, but the profile covers it only in part. hidden: the profile has
 * it at least in part, and no text of the CV answers it. gap: the profile does not have it.
 */
export type Shown = "shown" | "partial" | "hidden" | "gap";

export interface RequirementCoverage {
  requirement: MergedRequirement;
  shown: Shown;
  /** What the match misses in the profile. */
  missing: string | null;
}

export interface ShownCount {
  shown: number;
  partial: number;
  total: number;
}

export interface VacancyCoverage {
  vacancy_id: string;
  counts: Record<Priority, ShownCount>;
}

export interface Coverage {
  vacancies: VacancyCoverage[];
  /** In the order of `requirements.json`, the most wanted first. */
  requirements: RequirementCoverage[];
  /** Place, work format, permits: the header and the letter deal with them, so they are not counted. */
  conditions: RequirementCoverage[];
}

export function coverageOf(cv: TailoredCv, requirements: GroupRequirements, match: GroupMatch, analyses: VacancyAnalysis[]): Coverage {
  const answered = new Set(cvLines(cv).flatMap((line) => line.requirements));
  // An education entry names its unit and no requirement.
  const education = new Set(cv.education?.map(({ unit }) => unit));
  const all = requirements.requirements.map((requirement): RequirementCoverage => {
    const found = match.matches.find(({ requirement_id }) => requirement_id === requirement.id);
    const missing = found?.missing ?? null;
    // A text cannot answer what the profile does not have, whatever it names.
    if (!found || found.status === "gap") return { requirement, shown: "gap", missing };
    const inCv = answered.has(requirement.id) || (found.units ?? []).some((unit) => education.has(unit));
    return { requirement, shown: !inCv ? "hidden" : found.status === "partial" ? "partial" : "shown", missing };
  });
  const counted = all.filter(({ requirement }) => requirement.kind !== "work_condition");
  return {
    vacancies: analyses.map((analysis) => {
      const counts: VacancyCoverage["counts"] = { must_have: { shown: 0, partial: 0, total: 0 }, nice_to_have: { shown: 0, partial: 0, total: 0 } };
      for (const { requirement, shown } of counted) {
        const own = requirement.members.filter(({ vacancy_id }) => vacancy_id === analysis.vacancy_id).map(({ requirement_id }) => requirement_id);
        if (own.length === 0) continue;
        // The priority this vacancy gives it, not the one of the group.
        const must = analysis.requirements.some(({ id, priority }) => own.includes(id) && priority === "must_have");
        const count = counts[must ? "must_have" : "nice_to_have"];
        count.total++;
        if (shown === "shown" || shown === "partial") count[shown]++;
      }
      return { vacancy_id: analysis.vacancy_id, counts };
    }),
    requirements: counted,
    conditions: all.filter(({ requirement }) => requirement.kind === "work_condition"),
  };
}
