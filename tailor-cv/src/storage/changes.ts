// What a new merge or match changed, in words: the candidate sees it after a rerun (ADR 34, "One confirmation").
import type { GroupMatch, GroupRequirements } from "../contract/index.ts";

const quoted = (text: string | null): string => (text === null ? "nothing" : `"${text}"`);

/** Differences between two merges of a group; empty when the candidate would see the same. */
export function requirementChanges(before: GroupRequirements | null, after: GroupRequirements): string[] {
  if (!before) return [];
  const changes: string[] = [];
  for (const [key, name] of [["target_title", "target title"], ["seniority", "seniority"]] as const) {
    if (before[key] !== after[key]) changes.push(`${name}: ${quoted(before[key])} -> ${quoted(after[key])}`);
  }
  const list = <T extends { id: string; text: string }>(name: string, old: T[], now: T[], differences: (a: T, b: T) => string[]): void => {
    for (const entry of now) {
      const known = old.find(({ id }) => id === entry.id);
      if (!known) changes.push(`new ${name} ${entry.id}: ${quoted(entry.text)}`);
      else {
        const found = [...(known.text === entry.text ? [] : [`${quoted(known.text)} -> ${quoted(entry.text)}`]), ...differences(known, entry)];
        if (found.length > 0) changes.push(`${name} ${entry.id}: ${found.join("; ")}`);
      }
    }
    for (const { id, text } of old) if (!now.some((entry) => entry.id === id)) changes.push(`${name} ${id} is gone: ${quoted(text)}`);
  };
  list("requirement", before.requirements, after.requirements, (a, b) => {
    // Another number of vacancies in the group alone changes every line and says nothing about the requirement.
    if (a.vacancy_count === b.vacancy_count && a.priority === b.priority) return [];
    const count = (r: typeof a, file: GroupRequirements): string => `${r.vacancy_count} of ${file.vacancy_count}, ${r.priority}`;
    return [`${count(a, before)} -> ${count(b, after)}`];
  });
  list("problem", before.problems ?? [], after.problems ?? [], () => []);
  return changes;
}

/** Differences between two matches of a group. */
export function matchChanges(before: GroupMatch | null, after: GroupMatch, requirements: GroupRequirements): string[] {
  if (!before) return [];
  const textOf = new Map(requirements.requirements.map(({ id, text }) => [id, text]));
  return after.matches.flatMap((match) => {
    const name = `${match.requirement_id} ${quoted(textOf.get(match.requirement_id) ?? null)}`;
    const old = before.matches.find(({ requirement_id }) => requirement_id === match.requirement_id);
    if (!old) return [`${name}: new, ${match.status}`];
    const added = (match.units ?? []).filter((ref) => !old.units?.includes(ref));
    const removed = (old.units ?? []).filter((ref) => !match.units?.includes(ref));
    const found = [
      ...(old.status === match.status ? [] : [`${old.status} -> ${match.status}`]),
      ...(added.length > 0 ? [`now also shown by ${added.join(", ")}`] : []),
      ...(removed.length > 0 ? [`no longer shown by ${removed.join(", ")}`] : []),
      ...(old.missing === match.missing ? [] : [`missing: ${quoted(old.missing)} -> ${quoted(match.missing)}`]),
    ];
    return found.length > 0 ? [`${name}: ${found.join("; ")}`] : [];
  });
}
