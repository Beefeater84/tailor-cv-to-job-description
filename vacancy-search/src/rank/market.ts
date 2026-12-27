// The market map of a group: how many of its vacancies ask for each skill, and what the profile says about it.
import type { NamedSkills, OwnSkill } from "./skills.ts";
import type { KnownSkill } from "./vocabulary.ts";

export interface MarketSkill {
  name: string;
  /** Vacancies that ask for it, each counted once. */
  vacancies: number;
  /** not_in_profile: the profile does not name it. The candidate may still have it. Null without a profile or its skills. */
  state: OwnSkill["state"] | "not_in_profile" | null;
  /** Only with the state implied: the skills of the profile it follows from, such as PostgreSQL for SQL. */
  through: string[] | null;
  /** Asked for nearly everywhere, such as Git: it says little about a role. */
  is_general: boolean;
}

export interface MarketMap {
  /** The vacancies counted: all but the hidden ones. */
  vacancies: number;
  /** Of these, those in which no skill was recognised. */
  without_skills: number;
  /** The most asked first; null when there are none. */
  skills: MarketSkill[] | null;
}

/** `named`: the skills of each vacancy that is not hidden. */
export function marketMap(named: NamedSkills[], states: Map<KnownSkill, OwnSkill>): MarketMap {
  const counts = new Map<KnownSkill, number>();
  const all = named.map(({ asked, others }) => new Set([...asked.map(({ skill }) => skill), ...others].map(({ counted_as }) => counted_as)));
  for (const skills of all) for (const skill of skills) counts.set(skill, (counts.get(skill) ?? 0) + 1);
  const skills = [...counts]
    .map(([skill, vacancies]): MarketSkill => ({
      name: skill.name,
      vacancies,
      state: states.size === 0 ? null : (states.get(skill)?.state ?? "not_in_profile"),
      through: states.get(skill)?.through ?? null,
      is_general: skill.general,
    }))
    .sort((a, b) => b.vacancies - a.vacancies || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
  return { vacancies: all.length, without_skills: all.filter(({ size }) => size === 0).length, skills: skills.length > 0 ? skills : null };
}
