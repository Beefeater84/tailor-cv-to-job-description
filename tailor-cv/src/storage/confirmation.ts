// The items of a group the candidate confirms: the merge, the match and its gaps.
import type {
  ConfirmationItem,
  GroupConfirmation,
  GroupMatch,
  GroupRequirements,
  RequirementsDraft,
} from "../contract/index.ts";
import { hashOf } from "./inputs.ts";

/** One item of a group the candidate has not answered. */
export interface OpenGroupItem {
  item: string;
  /** missing: there is no value. new: never answered. changed: it is not what was confirmed. correction: a corrected requirement or match that has not changed since. */
  reason: "missing" | "new" | "changed" | "correction";
  /** The title, the seniority, or the text of the problem or requirement; null when missing. */
  value: string | null;
  /** false: the candidate may skip it. */
  required: boolean;
}

export interface GroupItem {
  item: string;
  value: string | null;
  sha256: string;
  /** Only for a requirement: the hash without its priority. A correction rests on it: a new priority does not carry it out. */
  content?: string;
}

/** Every item that can be answered, with its value and the hash of what the candidate sees. */
export function groupItems(requirements: GroupRequirements, match: GroupMatch): GroupItem[] {
  const matchOf = new Map(match.matches.map((m) => [m.requirement_id, m]));
  return [
    { item: "target_title", value: requirements.target_title, sha256: hashOf(requirements.target_title) },
    { item: "seniority", value: requirements.seniority, sha256: hashOf(requirements.seniority) },
    ...(requirements.problems ?? []).map(({ id, text }) => ({ item: `problems/${id}`, value: text, sha256: hashOf(text) })),
    ...requirements.requirements.map(({ id, text, kind, members, priority }) => {
      const found = matchOf.get(id);
      // The order of members and units means nothing, so it reopens nothing.
      const shown = {
        text,
        kind,
        members: members.map((m) => `${m.vacancy_id}/${m.requirement_id}`).sort(),
        status: found?.status,
        units: found?.units && [...found.units].sort(),
        missing: found?.missing,
      };
      return { item: `requirements/${id}`, value: text, sha256: hashOf({ ...shown, priority }), content: hashOf(shown) };
    }),
  ];
}

/** What the candidate must still answer about the group. */
export function openGroupItems(
  requirements: GroupRequirements,
  match: GroupMatch,
  confirmation: GroupConfirmation | null,
): OpenGroupItem[] {
  const answers = new Map((confirmation?.items ?? []).map((entry) => [entry.item, entry]));
  return groupItems(requirements, match).flatMap(({ item, value, sha256, content }): OpenGroupItem[] => {
    const answer = answers.get(item);
    const required = item === "target_title";
    if (!answer) return [{ item, reason: value === null ? "missing" : "new", value, required }];
    // A corrected requirement or match must run again; a corrected title, seniority or problem is applied by code.
    if (item.startsWith("requirements/") && answer.decision === "corrected" && answer.via === "candidate") {
      // An older file has the hash with the priority.
      return [{ item, reason: answer.sha256 === content || answer.sha256 === sha256 ? "correction" : "changed", value, required }];
    }
    if (answer.sha256 !== sha256) return [{ item, reason: "changed", value, required }];
    return [];
  });
}

/** The merge with the candidate's answers about the title, the seniority and the problems applied. */
export function applyConfirmation<T extends Pick<RequirementsDraft, "target_title" | "seniority" | "problems">>(
  merge: T,
  items: ConfirmationItem[],
): T {
  const answers = new Map(items.map((entry) => [entry.item, entry]));
  const applied = (item: string, value: string | null): string | null => {
    const answer = answers.get(item);
    if (answer?.decision === "corrected") return answer.answer;
    return answer?.decision === "skipped" ? null : value;
  };
  const problems = (merge.problems ?? []).flatMap((problem) => {
    const text = applied(`problems/${problem.id}`, problem.text);
    return text === null ? [] : [{ ...problem, text }];
  });
  return {
    ...merge,
    target_title: applied("target_title", merge.target_title),
    seniority: applied("seniority", merge.seniority),
    problems: problems.length > 0 ? problems : null,
  };
}
