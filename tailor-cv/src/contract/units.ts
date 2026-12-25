// References to the units of a candidate profile, used by match.json and cv.json (ADR 34).
import type { CandidateProfile } from "./types.ts";

/** Every kind of unit a text can come from. */
export const PROFILE_UNIT_KINDS = [
  "person",
  "search",
  "contacts",
  "skill",
  "achievement",
  "job",
  "job_project",
  "side_project",
  "period_note",
  "language",
  "qualification",
  "certification",
  "hobby",
] as const;
export type ProfileUnitKind = (typeof PROFILE_UNIT_KINDS)[number];

/** A unit of the profile and the reference to it. */
export interface ProfileUnit {
  /** The id of the unit, or a path for a block without ids: "person", "languages/0". */
  ref: string;
  kind: ProfileUnitKind;
  /** Short name for a list or a page. */
  label: string;
  /** The job or the project outside jobs the unit belongs to; null when it belongs to none. */
  owner: string | null;
  /** For a skill: the jobs and projects outside jobs its evidence belongs to; null for a skill without evidence and for other kinds. */
  evidence_owners: string[] | null;
}

/** All units of a profile, in document order. Paths count from 0 and hold only for this profile. */
export function profileUnits(profile: CandidateProfile): ProfileUnit[] {
  const units: (Omit<ProfileUnit, "evidence_owners"> & { evidence_owners?: string[] | null })[] = [
    { ref: "person", kind: "person", label: profile.person.name ?? "Person", owner: null },
    { ref: "search", kind: "search", label: "Search goals and location", owner: null },
    { ref: "contacts", kind: "contacts", label: "Contacts", owner: null },
  ];
  const ownerOf = new Map<string, string>();
  profile.jobs?.forEach((job) => {
    ownerOf.set(job.id, job.id);
    units.push({ ref: job.id, kind: "job", label: job.company, owner: job.id });
    for (const project of job.projects) {
      ownerOf.set(project.id, job.id);
      units.push({ ref: project.id, kind: "job_project", label: project.name, owner: job.id });
    }
  });
  profile.projects?.forEach((project) => {
    ownerOf.set(project.id, project.id);
    units.push({ ref: project.id, kind: "side_project", label: project.name, owner: project.id });
  });
  profile.achievements?.forEach(({ id, result, project }) =>
    units.push({ ref: id, kind: "achievement", label: result, owner: ownerOf.get(project) ?? null }),
  );
  profile.skills?.forEach(({ id, name, evidence }) => {
    const owners = evidence?.map((ref) => ownerOf.get(ref)).filter((owner) => owner !== undefined);
    units.push({ ref: id, kind: "skill", label: name, owner: null, evidence_owners: owners ? [...new Set(owners)] : null });
  });
  profile.period_notes?.forEach(({ id, note }) => units.push({ ref: id, kind: "period_note", label: note, owner: null }));
  profile.languages?.forEach(({ name, level }, i) =>
    units.push({ ref: `languages/${i}`, kind: "language", label: `${name}: ${level}`, owner: null }),
  );
  profile.education.qualifications?.forEach(({ title }, i) =>
    units.push({ ref: `education/qualifications/${i}`, kind: "qualification", label: title, owner: null }),
  );
  profile.education.certifications?.forEach(({ name }, i) =>
    units.push({ ref: `education/certifications/${i}`, kind: "certification", label: name, owner: null }),
  );
  profile.hobbies?.forEach(({ name }, i) => units.push({ ref: `hobbies/${i}`, kind: "hobby", label: name, owner: null }));
  return units.map((unit) => ({ evidence_owners: null, ...unit }));
}
