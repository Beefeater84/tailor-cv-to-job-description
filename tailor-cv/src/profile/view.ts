// The profile as an input of a step: everything for the match, a selection for the writing. A key without a value is
// left out, achievements stand under their project, and every unit has the `ref` that match.json and cv.json name it by.
import type { Achievement, CandidateProfile, GroupMatch, GroupRequirements, Period, Skill } from "../contract/index.ts";
import { hasTerm } from "../contract/index.ts";
import { isBacked } from "./changes.ts";
import { monthKey } from "./month.ts";

type View = Record<string, unknown>;

/** Without the keys that have no value and without `drop`. */
function compact(value: object, drop: string[] = []): View {
  return Object.fromEntries(Object.entries(value).filter(([key, child]) => child !== null && child !== undefined && !drop.includes(key)));
}

/** Which units go in, in full. */
interface Selection {
  achievements: Set<string>;
  /** Projects with their context. */
  contexts: Set<string>;
  skills: Set<string>;
}

/** What a step does not get, so that nothing is missing silently. */
export interface LeftOut {
  /** Result only. */
  achievements: { ref: string; project: string; result: string }[] | null;
  /** Projects shown without their context. */
  contexts: string[] | null;
  skills: { ref: string; name: string }[] | null;
  /** Blocks of the profile that are not in the input at all. */
  blocks: string[];
}

export interface ProfileView {
  profile: View;
  left_out: LeftOut;
}

/** What a source CV said about a skill. An edit of the skill in the chat drops the quote; the log still has it. */
export type SkillNotes = Map<string, string>;

const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);

function build(profile: CandidateProfile, selection: Selection | null, notes: SkillNotes, leaveOut: string[]): ProfileView {
  const has = (kind: keyof Selection, id: string): boolean => selection === null || selection[kind].has(id);
  const achievements = profile.achievements ?? [];
  const skills = profile.skills ?? [];
  const achievementsOf = (project: string): View[] | null =>
    orNull(
      achievements
        .filter((entry) => entry.project === project && has("achievements", entry.id))
        .map((entry) => ({ ref: entry.id, ...compact(entry, ["id", "project", "origin"]) })),
    );
  const project = (entry: { id: string }): View => ({
    ref: entry.id,
    ...compact(entry, ["id", "origin", ...(has("contexts", entry.id) ? [] : ["context"])]),
    ...compact({ achievements: achievementsOf(entry.id) }),
  });
  const skill = (entry: Skill): View => ({
    ref: entry.id,
    ...compact(entry, ["id", "origin"]),
    ...(isBacked(entry, profile) ? {} : { not_backed: "no evidence and no decision of the candidate" }),
    // The readers keep what the CV says about a skill in the quote: where and how it was used, other names, years.
    // Link addresses say nothing here and take a third of the text.
    ...compact({ source_says: ((entry.origin.kind === "source_cv" ? entry.origin.quote : notes.get(entry.id)) ?? null)?.replace(/\]\(https?:[^)\s]*\)/g, "]") ?? null }),
  });
  const byPath = (block: string, entries: object[] | null): View[] | null =>
    entries && entries.map((entry, i) => ({ ref: `${block}/${i}`, ...compact(entry, ["origin"]) }));
  const single = (key: "person" | "search" | "contacts"): View => ({ ref: key, ...compact(profile[key], ["origin"]) });

  const projects = [...(profile.jobs ?? []).flatMap((job) => job.projects), ...(profile.projects ?? [])];
  return {
    profile: compact(
      {
        person: single("person"),
        search: single("search"),
        contacts: single("contacts"),
        jobs:
          profile.jobs?.map((job) => ({
            ref: job.id,
            ...compact(job, ["id", "origin", "roles", "projects"]),
            roles: job.roles.map((role) => compact(role)),
            projects: job.projects.map(project),
          })) ?? null,
        projects_outside_jobs: profile.projects?.map(project) ?? null,
        period_notes: profile.period_notes?.map((note) => ({ ref: note.id, ...compact(note, ["id", "origin"]) })) ?? null,
        skills: orNull(skills.filter(({ id }) => has("skills", id)).map(skill)),
        languages: byPath("languages", profile.languages),
        qualifications: byPath("education/qualifications", profile.education.qualifications),
        certifications: byPath("education/certifications", profile.education.certifications),
        hobbies: byPath("hobbies", profile.hobbies),
        decisions: profile.decisions?.map((decision) => compact(decision)) ?? null,
      },
      leaveOut,
    ),
    left_out: {
      achievements: orNull(
        achievements.filter(({ id }) => !has("achievements", id)).map(({ id, project: of, result }) => ({ ref: id, project: of, result })),
      ),
      contexts: orNull(projects.filter(({ id, context }) => context !== null && !has("contexts", id)).map(({ id }) => id)),
      skills: orNull(skills.filter(({ id }) => !has("skills", id)).map(({ id, name }) => ({ ref: id, name }))),
      blocks: leaveOut,
    },
  };
}

/** For the match: every fact. The contacts prove no requirement, so the match does not get them. */
export function wholeProfile(profile: CandidateProfile, notes: SkillNotes = new Map()): ProfileView {
  return build(profile, null, notes, ["contacts"]);
}

/** How many projects stand for a skill that the match names without a project or an achievement. */
const PROJECTS_FOR_A_SKILL = 2;

/**
 * For the writing: what the match names, and what the rules need whatever the match says.
 * - Always: the person, the search, the contacts, every job with its roles and duties, every project with its name and
 *   dates, languages, education, notes, hobbies, decisions. The order of the jobs, the gaps and the years depend on them.
 * - Achievements the match names, all of a project the match names, and all of a job or a side project that would have none.
 * - The context of a project the match names or that has a named achievement.
 * - Skills the match names or a vacancy asks for by name. Other skills stay out of the CV anyway (SKILL-01).
 * - For a skill the match names alone: its most recent projects, so that a bullet can show it (GEN-12).
 * `also`: units the writer asks for after reading `left_out`.
 */
export function selectProfile(
  profile: CandidateProfile,
  { requirements, match, also = [], notes = new Map() }: { requirements: GroupRequirements; match: GroupMatch; also?: string[]; notes?: SkillNotes },
): ProfileView {
  const achievements = profile.achievements ?? [];
  const jobProjects = new Map((profile.jobs ?? []).map((job) => [job.id, job.projects.map(({ id }) => id)]));
  const lastRole = (roles: { period: Period }[]): Period | null => roles.map(({ period }) => period).sort((a, b) => monthKey(b.end, "end") - monthKey(a.end, "end"))[0] ?? null;
  const ends = new Map<string, number>(
    [
      ...(profile.jobs ?? []).flatMap((job) => job.projects.map(({ id, period }) => [id, period ?? lastRole(job.roles)] as const)),
      ...(profile.projects ?? []).map(({ id, period }) => [id, period] as const),
    ].map(([id, period]) => [id, period ? monthKey(period.end, "end") : 0]),
  );

  const selection: Selection = { achievements: new Set(), contexts: new Set(), skills: new Set() };
  const addProject = (id: string): void => {
    selection.contexts.add(id);
    for (const entry of achievements) if (entry.project === id) selection.achievements.add(entry.id);
  };
  const add = (ref: string): void => {
    const achievement: Achievement | undefined = achievements.find(({ id }) => id === ref);
    if (achievement) {
      selection.achievements.add(ref);
      selection.contexts.add(achievement.project);
    } else if (ref.startsWith("prj-")) addProject(ref);
    else if (ref.startsWith("skill-")) selection.skills.add(ref);
  };

  for (const { units } of match.matches) {
    units?.forEach(add);
    if (!units || units.some((ref) => /^(ach|prj)-/.test(ref))) continue;
    for (const ref of units) {
      const evidence = profile.skills?.find(({ id }) => id === ref)?.evidence ?? [];
      const projects = evidence.flatMap((id) => jobProjects.get(id) ?? [id]);
      [...new Set(projects)]
        .sort((a, b) => (ends.get(b) ?? 0) - (ends.get(a) ?? 0))
        .slice(0, PROJECTS_FOR_A_SKILL)
        .forEach(addProject);
    }
  }
  for (const ref of also) {
    add(ref);
    jobProjects.get(ref)?.forEach(addProject);
  }
  const asked = [...requirements.keywords.map(({ term }) => term), ...requirements.requirements.map(({ text }) => text)];
  for (const { id, name } of profile.skills ?? []) if (asked.some((text) => hasTerm(text, name))) selection.skills.add(id);
  // A job in the CV needs bullets when the profile has achievements for it (EXP-03).
  for (const projects of [...jobProjects.values(), ...(profile.projects ?? []).map(({ id }) => [id])]) {
    const own = achievements.filter(({ project }) => projects.includes(project));
    if (!own.some(({ id }) => selection.achievements.has(id))) own.forEach(({ id }) => selection.achievements.add(id));
  }
  return build(profile, selection, notes, []);
}
