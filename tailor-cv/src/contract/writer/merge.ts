// The part of the merge code does: counts, unions, flags and the order. A model never writes a count.
import type {
  GroupRequirements,
  LanguageLevel,
  MergedRequirement,
  Priority,
  RequirementsDraft,
  UnitedValue,
  VacancyAnalysis,
} from "./types.ts";
import { normalizeSpace } from "./text.ts";

const LEVELS: LanguageLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2", "native"];

/** Must-have when at least half of the vacancies that name it demand it. */
export function mergedPriority(vacancyCount: number, mustHaveCount: number): Priority {
  return mustHaveCount * 2 >= vacancyCount ? "must_have" : "nice_to_have";
}

function sameValue(text: string): string {
  return normalizeSpace(text).toLowerCase();
}

/** Every key of the list with the vacancies that have it, in first-seen order. */
function unite(entries: { value: string; vacancyId: string }[]): UnitedValue[] {
  const found = new Map<string, UnitedValue>();
  for (const { value, vacancyId } of entries) {
    const known = found.get(sameValue(value));
    if (!known) found.set(sameValue(value), { value, vacancy_ids: [vacancyId] });
    else if (!known.vacancy_ids.includes(vacancyId)) known.vacancy_ids.push(vacancyId);
  }
  return [...found.values()];
}

function sortMembers<M extends { vacancy_id: string }>(members: M[], idOf: (member: M) => string): M[] {
  const key = (member: M): string => `${member.vacancy_id}/${idOf(member)}`;
  return [...members].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

function orNull<T>(list: T[]): T[] | null {
  return list.length > 0 ? list : null;
}

/** Whether every vacancy requirement is in exactly one merged requirement, and every member exists. */
export function checkMembers(draft: RequirementsDraft, analyses: VacancyAnalysis[]): string[] {
  const violations: string[] = [];
  const check = <M extends { vacancy_id: string }>(
    list: "requirements" | "problems",
    merged: { id: string; members: M[] }[],
    idOf: (member: M) => string,
    all: boolean,
  ): void => {
    const known = new Set(analyses.flatMap((a) => (a[list] ?? []).map(({ id }) => `${a.vacancy_id}/${id}`)));
    const usedBy = new Map<string, string>();
    merged.forEach((entry, i) =>
      entry.members.forEach((member, j) => {
        const at = `/${list}/${i}/members/${j}`;
        const key = `${member.vacancy_id}/${idOf(member)}`;
        if (!analyses.some((a) => a.vacancy_id === member.vacancy_id)) {
          violations.push(`${at}: vacancy "${member.vacancy_id}" is not in the group`);
        } else if (!known.has(key)) {
          violations.push(`${at}: unknown ${list.slice(0, -1)} "${idOf(member)}" of vacancy "${member.vacancy_id}"`);
        }
        const other = usedBy.get(key);
        if (other !== undefined) violations.push(`${at}: "${key}" is already in "${other}"`);
        else usedBy.set(key, entry.id);
      }),
    );
    if (!all) return;
    for (const key of known) if (!usedBy.has(key)) violations.push(`/${list}: "${key}" is in no merged requirement`);
  };
  check("requirements", draft.requirements, (member) => member.requirement_id, true);
  check("problems", draft.problems ?? [], (member) => member.problem_id, false);
  return violations;
}

/** Everything in requirements.json that code derives from the draft and the analyses. Expects a draft that passes checkMembers. */
export function mergeAnalyses(
  draft: RequirementsDraft,
  groupAnalyses: VacancyAnalysis[],
): Omit<GroupRequirements, "schema_version" | "group_id" | "created_at" | "usage" | "inputs"> {
  // A fixed order, so that the order in which vacancies were added changes nothing.
  const analyses = [...groupAnalyses].sort((a, b) => (a.vacancy_id < b.vacancy_id ? -1 : 1));
  const priorityOf = new Map(
    analyses.flatMap((a) => a.requirements.map(({ id, priority }) => [`${a.vacancy_id}/${id}`, priority] as const)),
  );
  const requirements: MergedRequirement[] = draft.requirements.map(({ id, text, kind, members }) => {
    const vacancies = new Set(members.map((m) => m.vacancy_id));
    // A vacancy counts once, as must-have when any of its members is.
    const demanding = new Set(
      members.filter((m) => priorityOf.get(`${m.vacancy_id}/${m.requirement_id}`) === "must_have").map((m) => m.vacancy_id),
    );
    return {
      id,
      text,
      kind,
      members: sortMembers(members, (m) => m.requirement_id),
      vacancy_count: vacancies.size,
      must_have_count: demanding.size,
      priority: mergedPriority(vacancies.size, demanding.size),
    };
  });
  // GEN-02: more vacancies first, then must-have. The rest only makes the order independent of the draft.
  requirements.sort(
    (a, b) =>
      b.vacancy_count - a.vacancy_count ||
      Number(b.priority === "must_have") - Number(a.priority === "must_have") ||
      b.must_have_count - a.must_have_count ||
      (a.id < b.id ? -1 : 1),
  );

  const mergedIdOf = new Map(
    requirements.flatMap((r) => r.members.map((m) => [`${m.vacancy_id}/${m.requirement_id}`, r.id] as const)),
  );
  const collect = (values: (analysis: VacancyAnalysis) => string[]): UnitedValue[] =>
    unite(analyses.flatMap((a) => values(a).map((value) => ({ value, vacancyId: a.vacancy_id }))));
  const half = (flag: (analysis: VacancyAnalysis) => boolean): boolean => analyses.filter(flag).length * 2 >= analyses.length;

  return {
    vacancy_count: analyses.length,
    target_title: draft.target_title,
    seniority: draft.seniority,
    requirements,
    responsibilities: orNull(collect((a) => (a.responsibilities ?? []).map(({ text }) => text))),
    keywords: collect((a) => a.keywords.map(({ term }) => term)).map(({ value, vacancy_ids }) => {
      const ids = analyses.flatMap((a) =>
        a.keywords
          .filter(({ term }) => sameValue(term) === sameValue(value))
          .flatMap(({ requirements: own }) => (own ?? []).map((id) => mergedIdOf.get(`${a.vacancy_id}/${id}`)))
          .filter((id) => id !== undefined),
      );
      return { term: value, vacancy_ids, requirement_ids: orNull([...new Set(ids)]) };
    }),
    areas_of_work: orNull(collect((a) => (a.areas_of_work ?? []).map(({ name }) => name))),
    industries: orNull(collect((a) => (a.industry ? [a.industry.value] : []))),
    market_types: orNull(collect((a) => a.market_types?.value ?? [])),
    languages: orNull(
      collect((a) => (a.languages ?? []).map(({ name }) => name)).map(({ value, vacancy_ids }) => {
        const ranks = analyses
          .flatMap((a) => a.languages ?? [])
          .filter(({ name, level }) => level !== null && sameValue(name) === sameValue(value))
          .map(({ level }) => LEVELS.indexOf(level as LanguageLevel));
        return { name: value, level: LEVELS[Math.max(-1, ...ranks)] ?? null, vacancy_ids };
      }),
    ),
    technical_role: half((a) => a.technical_role),
    ai_role: half((a) => a.ai_role),
    problems: draft.problems?.map((problem) => ({ ...problem, members: sortMembers(problem.members, (m) => m.problem_id) })) ?? null,
  };
}
