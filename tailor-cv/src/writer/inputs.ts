// Inputs that more than one step gets: the writer and the validator read the same requirements.
import type { GroupConfirmation, GroupMatch, GroupRequirements } from "../contract/index.ts";

/** What the candidate said about a requirement whose merge or match they corrected. */
export function candidateSays(confirmation: GroupConfirmation | null): Map<string, string | null> {
  return new Map(
    (confirmation?.items ?? [])
      .filter(({ item, decision }) => item.startsWith("requirements/") && decision === "corrected")
      .map(({ item, answer }) => [item.replace("requirements/", ""), answer]),
  );
}

/** The merged requirements with their match and the vacancies' terms for each, in one list. */
export function requirementsInput(requirements: GroupRequirements, match: GroupMatch, says: Map<string, string | null>): object {
  const asked = (count: number): string => `${count} of ${requirements.vacancy_count}`;
  const matchOf = new Map(match.matches.map((entry) => [entry.requirement_id, entry]));
  const terms = (id: string): string[] => requirements.keywords.filter(({ requirement_ids }) => requirement_ids?.includes(id)).map(({ term }) => term);
  const values = (list: { value: string; vacancy_ids: string[] }[] | null): string[] | null =>
    list && [...list].sort((a, b) => b.vacancy_ids.length - a.vacancy_ids.length).map(({ value }) => value);
  return {
    target_title: requirements.target_title,
    seniority: requirements.seniority,
    technical_role: requirements.technical_role,
    ai_role: requirements.ai_role,
    problems: requirements.problems?.map(({ text }) => text) ?? null,
    requirements: requirements.requirements.map(({ id, text, kind, priority, vacancy_count }) => {
      const { status, units, missing } = matchOf.get(id) ?? { status: "gap", units: null, missing: null };
      return { id, text, kind, priority, asked_by: asked(vacancy_count), terms: terms(id), status, units, missing, ...(says.get(id) ? { candidate_says: says.get(id) } : {}) };
    }),
    other_terms: requirements.keywords.filter(({ requirement_ids }) => !requirement_ids).map(({ term }) => term),
    responsibilities: values(requirements.responsibilities),
    areas_of_work: values(requirements.areas_of_work),
    industries: values(requirements.industries),
    market_types: values(requirements.market_types),
    languages: requirements.languages?.map(({ name, level }) => ({ name, level })) ?? null,
  };
}
