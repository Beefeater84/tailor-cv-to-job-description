// The candidate as short as a model needs it to judge whether a found vacancy is worth a CV. It is read once for a batch
// of vacancies, so long texts are cut and what proves no requirement is left out. No name and no contacts.
import type { CandidateProfile, JobProject, Period, SideProject } from "../contract/index.ts";
import { isBacked } from "./changes.ts";
import { computeFacts } from "./computed.ts";
import { compare, monthKey } from "./month.ts";

/** Longer texts end with "…" there. */
const LONGEST_TEXT = 300;

export interface BriefProject {
  ref: string;
  name: string;
  role?: string;
  period?: string;
  /** Names of the skills with this project as evidence. */
  skills?: string;
  context?: string;
  result?: string;
  achievements?: { ref: string; result: string }[];
}

/**
 * Every unit has the `ref` that the other steps name it by. A block, and a field of the person and the search, is null
 * when the profile does not say; inside the entries of a list a key without a value is left out.
 */
export interface CandidateBrief {
  person: { ref: "person"; title: string | null; level: string | null };
  search: { ref: "search"; target_roles: string[] | null; apply_locations: string[] | null; relocation: string | null; region: string | null; current_city: string | null; time_zone: string | null; work_formats: string[] | null };
  total_years: number | null;
  /** `skills`: names of the skills with the job itself as evidence, not only a project of it. */
  jobs: { ref: string; company: string; industry?: string; market_types?: string[]; period: string; skills?: string; roles: { title: string; period: string; description?: string; duties?: string[] }[]; projects?: BriefProject[] }[] | null;
  projects_outside_jobs: BriefProject[] | null;
  /** Names by ref. */
  skills: Record<string, string> | null;
  /** Skills the profile names without work behind them. */
  skills_only_named: Record<string, string> | null;
  languages: { ref: string; name: string; level: string }[] | null;
  qualifications: { ref: string; title: string; institution?: string; year?: string }[] | null;
  certifications: { ref: string; name: string; issuer?: string; year?: string }[] | null;
}

type Filled<T> = { [K in keyof T as null extends T[K] ? never : K]: T[K] } & { [K in keyof T as null extends T[K] ? K : never]?: NonNullable<T[K]> };

/** Without the keys that have no value. */
const filled = <T extends object>(value: T): Filled<T> => Object.fromEntries(Object.entries(value).filter(([, child]) => child !== null && child !== undefined)) as Filled<T>;
const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);

function short(text: string): string;
function short(text: string | null): string | null;
function short(text: string | null): string | null {
  const line = text?.replace(/\s+/g, " ").trim() ?? "";
  if (line.length <= LONGEST_TEXT) return line || null;
  const cut = line.slice(0, LONGEST_TEXT);
  return `${cut.slice(0, cut.lastIndexOf(" ") > LONGEST_TEXT / 2 ? cut.lastIndexOf(" ") : LONGEST_TEXT)}…`;
}
const span = ({ start, end }: Period): string => `${start} to ${end}`;
/** From the start of the first role to the end of the last one. */
const wholeSpan = (periods: Period[]): string =>
  span({
    start: periods.map(({ start }) => start).sort((a, b) => compare(monthKey(a, "start"), monthKey(b, "start")))[0]!,
    end: periods.map(({ end }) => end).sort((a, b) => compare(monthKey(b, "end"), monthKey(a, "end")))[0]!,
  });

/** `now`: a job that goes on counts up to this day in `total_years`. */
export function candidateBrief(profile: CandidateProfile, now: Date): CandidateBrief {
  const { target_roles, apply_locations, relocation, region, current_city, time_zone, work_formats } = profile.search;
  const shownBy = (ref: string): string | null => (profile.skills ?? []).filter(({ evidence }) => evidence?.includes(ref)).map(({ name }) => name).join(", ") || null;
  const project = (entry: JobProject | SideProject): BriefProject =>
    filled({
      ref: entry.id,
      name: entry.name,
      role: "role" in entry ? entry.role : null,
      period: entry.period && span(entry.period),
      skills: shownBy(entry.id),
      context: short(entry.context),
      result: "result" in entry ? short(entry.result) : null,
      achievements: orNull(
        (profile.achievements ?? [])
          .filter((achievement) => achievement.project === entry.id)
          .map(({ id, result, number }) => ({ ref: id, result: `${short(result)}${number === null || result.includes(number) ? "" : ` (${number})`}` })),
      ),
    });
  const skills = (backed: boolean): Record<string, string> | null => {
    const own = (profile.skills ?? []).filter((skill) => isBacked(skill, profile) === backed);
    return own.length > 0 ? Object.fromEntries(own.map(({ id, name }) => [id, name])) : null;
  };
  return {
    person: { ref: "person", title: profile.person.title, level: profile.person.level },
    search: { ref: "search", target_roles, apply_locations, relocation, region, current_city, time_zone, work_formats },
    total_years: computeFacts(profile, { now, gapMonths: 0 }).total_years,
    jobs:
      profile.jobs?.map((job) =>
        filled({
          ref: job.id,
          company: job.company,
          industry: job.industry,
          market_types: job.market_types,
          period: wholeSpan(job.roles.map(({ period }) => period)),
          skills: shownBy(job.id),
          roles: job.roles.map(({ title, period, description, duties }) => filled({ title, period: span(period), description: short(description), duties: duties?.map((duty) => short(duty)) ?? null })),
          projects: orNull(job.projects.map(project)),
        }),
      ) ?? null,
    projects_outside_jobs: profile.projects?.map(project) ?? null,
    skills: skills(true),
    skills_only_named: skills(false),
    languages: profile.languages?.map(({ name, level }, i) => ({ ref: `languages/${i}`, name, level })) ?? null,
    qualifications: profile.education.qualifications?.map(({ title, institution, year }, i) => filled({ ref: `education/qualifications/${i}`, title, institution, year })) ?? null,
    certifications: profile.education.certifications?.map(({ name, issuer, year }, i) => filled({ ref: `education/certifications/${i}`, name, issuer, year })) ?? null,
  };
}

/** Every reference a reader of the brief can name. */
export function briefRefs({ person, search, jobs, projects_outside_jobs, skills, skills_only_named, languages, qualifications, certifications }: CandidateBrief): Set<string> {
  const projects = [...(jobs ?? []).flatMap((job) => job.projects ?? []), ...(projects_outside_jobs ?? [])];
  const units = [person, search, ...(jobs ?? []), ...projects, ...projects.flatMap(({ achievements }) => achievements ?? []), ...(languages ?? []), ...(qualifications ?? []), ...(certifications ?? [])];
  return new Set([...units.map(({ ref }) => ref), ...Object.keys(skills ?? {}), ...Object.keys(skills_only_named ?? {})]);
}
