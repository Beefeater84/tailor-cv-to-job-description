// Turns the agent's output into the candidate profile. Nothing the text of the CV does not show gets through: an item
// or a value without a match goes to `dropped`.
import { PROFILE_VERSION } from "../../contract/index.ts";
import type {
  Achievement,
  CandidateProfile,
  Job,
  JobProject,
  Origin,
  Period,
  ProfileSource,
  Role,
  SideProject,
  Skill,
} from "../../contract/index.ts";
import type { BlockId, UnmappedText } from "../coverage.ts";
import { IdAllocator, slugify } from "../ids.ts";
import { byMostRecent } from "../month.ts";
import {
  contains,
  containsAddress,
  containsDate,
  containsLevel,
  containsPhone,
  periodProblem,
} from "./backing.ts";
import type { AchievementItem, ExtractedCv, JobItem, RoleItem } from "./blocks.ts";

export interface BuiltProfile {
  profile: CandidateProfile;
  unmapped: UnmappedText[];
  dropped: UnmappedText[];
  warnings: string[];
}

/** Whether a quote backs a value. */
type Backs = (quote: string, value: string) => boolean;
const named: Backs = (quote, value) => contains(quote, value, { ignoreCase: true });

/** An item whose quotes are all in the text. */
interface Checked {
  block: BlockId;
  /** JSON pointer in the agent's output. */
  at: string;
  quote: string;
  item: object;
}

/** References between items that point nowhere: the agent has to fix them. */
export function referenceViolations(cv: ExtractedCv): string[] {
  const refs = new Set<string>();
  const violations: string[] = [];
  const add = (ref: string, at: string): void => {
    if (refs.has(ref)) violations.push(`/output${at}/ref: "${ref}" is used twice`);
    refs.add(ref);
  };
  cv.jobs.forEach((job, i) => {
    add(job.ref, `/jobs/${i}`);
    job.projects.forEach((project, j) => add(project.ref, `/jobs/${i}/projects/${j}`));
  });
  cv.projects.forEach((project, i) => add(project.ref, `/projects/${i}`));
  cv.skills.forEach((skill, i) =>
    skill.used_in.forEach((ref, j) => {
      if (!refs.has(ref)) violations.push(`/output/skills/${i}/used_in/${j}: no job or project has the ref "${ref}"`);
    }),
  );
  return violations;
}

export function buildProfile(cv: ExtractedCv, text: string, source: ProfileSource, updatedAt: string): BuiltProfile {
  const ids = new IdAllocator();
  const unmapped: UnmappedText[] = [];
  const dropped: UnmappedText[] = [];
  const warnings: string[] = [];
  const achievements: Achievement[] = [];
  /** The profile id of each ref with all the text of its job or project, to check where a skill was used. */
  const units = new Map<string, { id: string; text: string }>();

  const originOf = ({ quote }: Checked): Origin => ({ kind: "source_cv", source: source.id, quote, date: null });
  const dropItem = (block: BlockId, at: string, reason: string, item: unknown): null => {
    dropped.push({ block, place: at, reason, text: JSON.stringify(item) });
    return null;
  };

  /** Checks the quotes of an item; null, and the item is dropped, when one of them is not in the text. */
  function check(block: BlockId, at: string, item: { quotes: string[] }): Checked | null {
    const absent = item.quotes.filter((quote) => !contains(text, quote));
    if (absent.length > 0) {
      return dropItem(block, at, `not in the text of the CV: ${absent.map((quote) => JSON.stringify(quote)).join(", ")}`, item);
    }
    return { block, at, item, quote: [...new Set(item.quotes)].join("\n") };
  }

  /** An optional value: null when its quote does not show it. */
  function value<T extends string>(from: Checked, key: string, content: T | null, backs: Backs = named): T | null {
    if (content === null || backs(from.quote, content)) return content;
    dropped.push({ block: from.block, place: `${from.at}/${key}`, reason: "the quotes of the item do not show it", text: content });
    return null;
  }

  /** A value the item cannot be without: the whole item is dropped when its quote does not show it. */
  function hasRequired(from: Checked, key: string, content: string): boolean {
    if (named(from.quote, content)) return true;
    dropItem(from.block, from.at, `the quotes of the item do not show its ${key} "${content}"`, from.item);
    return false;
  }

  function values(from: Checked, key: string, contents: string[]): string[] | null {
    return nonEmpty(contents.filter((content, i) => value(from, `${key}/${i}`, content) !== null));
  }

  function period(from: Checked, content: Period | null): Period | null {
    const problem = content === null ? null : periodProblem(content, from.quote);
    if (problem === null) return content;
    dropped.push({ block: from.block, place: `${from.at}/period`, reason: problem, text: JSON.stringify(content) });
    return null;
  }

  /** Longer text (a duty, a context) is its own quote: it, or each of its lines, must be in the CV. */
  function passage(from: Checked, key: string, content: string | null): string | null {
    if (content === null || contains(text, content)) return content;
    const lines = content.split("\n").filter((line) => line.trim() !== "");
    if (lines.length > 1 && lines.every((line) => contains(text, line.replace(/^\s*[-*]\s+/, "")))) return content;
    dropped.push({ block: from.block, place: `${from.at}/${key}`, reason: "not in the text of the CV", text: content });
    return null;
  }

  function addAchievements(items: AchievementItem[], at: string, project: string): string[] {
    return items.flatMap((item, i) => {
      const from = check("P-05", `${at}/achievements/${i}`, item);
      if (!from || !hasRequired(from, "result", item.result)) return [];
      const number = value(from, "number", item.number);
      achievements.push({
        id: ids.next("ach", `${project.replace(/^prj-/, "")}-${slugify(item.result, 6)}`),
        project,
        result: item.result,
        number,
        number_context: value(from, "number_context", item.number_context),
        measure: value(from, "measure", item.measure),
        contribution: item.contribution,
        own_part: value(from, "own_part", item.own_part),
        how: value(from, "how", item.how),
        ai_involved: item.ai_involved,
        origin: originOf(from),
      });
      return [from.quote];
    });
  }

  function mapRole(item: RoleItem, at: string): { role: Role; quote: string } | null {
    const from = check("P-06", at, item);
    if (!from || !hasRequired(from, "title", item.title)) return null;
    if (item.period === null) {
      unmapped.push({ block: "P-06", place: at, reason: "a role needs a period, and the CV gives none", text: JSON.stringify(item) });
      warnings.push(`${item.title}: the role has no dates in the CV, so it is not in the profile`);
      return null;
    }
    const problem = periodProblem(item.period, from.quote);
    if (problem !== null) return dropItem("P-06", at, problem, item);
    const role: Role = {
      title: item.title,
      period: item.period,
      description: passage(from, "description", item.description),
      duties: nonEmpty(item.duties.filter((duty, i) => passage(from, `duties/${i}`, duty) !== null)),
    };
    return { role, quote: from.quote };
  }

  function mapJob(item: JobItem, i: number): Job[] {
    const at = `/jobs/${i}`;
    const from = check("P-06", at, item);
    if (!from || !hasRequired(from, "company", item.company)) return [];
    if (item.roles.every((role) => role.period === null)) {
      unmapped.push({ block: "P-06", place: at, reason: "a job needs a period, and the CV gives none", text: JSON.stringify(item) });
      warnings.push(`${item.company}: the job has no dates in the CV, so it is not in the profile`);
      return [];
    }
    const roles = item.roles.flatMap((role, j) => mapRole(role, `${at}/roles/${j}`) ?? []);
    if (roles.length === 0) {
      dropItem("P-06", at, "no role of the job can be kept, and a job needs one", item);
      warnings.push(`${item.company}: the job is not in the profile, because none of its roles can be kept`);
      return [];
    }
    from.quote = [...new Set([from.quote, ...roles.map((role) => role.quote)])].join("\n");
    const id = ids.next("job", slugify(item.company));
    const used = [from.quote, ...roles.flatMap(({ role }) => [role.description ?? "", ...(role.duties ?? [])])];

    const projects = item.projects.flatMap((project, j): JobProject[] => {
      const place = `${at}/projects/${j}`;
      const own = check("P-06", place, project);
      if (!own || !hasRequired(own, "name", project.name)) return [];
      const projectId = ids.next("prj", slugify(project.name));
      const context = passage(own, "context", project.context);
      const quotes = addAchievements(project.achievements, place, projectId);
      const projectText = [own.quote, context ?? "", ...quotes].join("\n");
      units.set(project.ref, { id: projectId, text: projectText });
      used.push(projectText);
      return [
        {
          id: projectId,
          name: project.name,
          context,
          role: value(own, "role", project.role),
          period: period(own, project.period),
          origin: originOf(own),
        },
      ];
    });
    // The contract links an achievement to a project, so a job without a named one has a project of its own name.
    if (projects.length === 0 || item.achievements.length > 0) {
      const projectId = ids.next("prj", slugify(item.company));
      used.push(...addAchievements(item.achievements, at, projectId));
      projects.push({ id: projectId, name: item.company, context: null, role: null, period: null, origin: originOf(from) });
    }
    units.set(item.ref, { id, text: used.join("\n") });
    return [
      {
        id,
        company: item.company,
        industry: value(from, "industry", item.industry),
        market_types: nonEmpty(item.market_types.filter((type) => value(from, "market_types", type) !== null)),
        roles: roles.map(({ role }) => role).sort(byMostRecent),
        projects,
        origin: originOf(from),
      },
    ];
  }

  function mapSideProjects(): SideProject[] {
    return cv.projects.flatMap((item, i) => {
      const from = check("P-07", `/projects/${i}`, item);
      if (!from || !hasRequired(from, "name", item.name)) return [];
      const id = ids.next("prj", slugify(item.name));
      const context = passage(from, "context", item.context);
      const quotes = addAchievements(item.achievements, from.at, id);
      units.set(item.ref, { id, text: [from.quote, context ?? "", ...quotes].join("\n") });
      return [
        {
          id,
          name: item.name,
          kind: item.kind,
          context,
          period: period(from, item.period),
          result: value(from, "result", item.result),
          link: value(from, "link", item.link, containsAddress),
          origin: originOf(from),
        },
      ];
    });
  }

  function mapSkills(): Skill[] {
    const skills = new Map<string, { name: string; evidence: Set<string>; quotes: Set<string> }>();
    cv.skills.forEach((item, i) => {
      const from = check("P-04", `/skills/${i}`, item);
      if (!from || !hasRequired(from, "name", item.name)) return;
      const key = item.name.toLowerCase();
      const skill = skills.get(key) ?? { name: item.name, evidence: new Set(), quotes: new Set() };
      skills.set(key, skill);
      skill.quotes.add(from.quote);
      item.used_in.forEach((ref, j) => {
        const unit = units.get(ref);
        if (unit && named(unit.text, item.name)) {
          skill.evidence.add(unit.id);
          return;
        }
        const reason = unit ? `the text of the job or project does not name "${item.name}"` : "the job or project is not in the profile";
        dropped.push({ block: "P-04", place: `${from.at}/used_in/${j}`, reason, text: ref });
      });
    });
    return [...skills.values()].map(({ name, evidence, quotes }) => ({
      id: ids.next("skill", slugify(name)),
      name,
      kind: null,
      evidence: nonEmpty([...evidence]),
      origin: { kind: "source_cv", source: source.id, quote: [...quotes].join("\n"), date: null },
    }));
  }

  function mapPerson(): CandidateProfile["person"] {
    const from = cv.person && check("P-01", "/person", cv.person);
    if (!cv.person || !from) return { name: null, title: null, level: null, origin: null };
    const person = {
      name: value(from, "name", cv.person.name),
      title: value(from, "title", cv.person.title),
      level: value(from, "level", cv.person.level),
    };
    return { ...person, origin: hasFacts(person) ? originOf(from) : null };
  }

  function mapSearch(): CandidateProfile["search"] {
    const item = cv.search;
    const from = item && check("P-02", "/search", item);
    const search = {
      target_roles: from ? values(from, "target_roles", item.target_roles) : null,
      apply_locations: from ? values(from, "apply_locations", item.apply_locations) : null,
      relocation: from ? value(from, "relocation", item.relocation) : null,
      region: from ? value(from, "region", item.region) : null,
      // A fixed value the CV may write in many ways and languages: the quote is there to check it.
      work_formats: from ? nonEmpty(item.work_formats) : null,
      current_city: from ? value(from, "current_city", item.current_city) : null,
      time_zone: from ? value(from, "time_zone", item.time_zone) : null,
    };
    return { ...search, origin: from && hasFacts(search) ? originOf(from) : null };
  }

  function mapContacts(): CandidateProfile["contacts"] {
    const item = cv.contacts;
    const from = item && check("P-03", "/contacts", item);
    const contacts = {
      phone: from ? value(from, "phone", item.phone, containsPhone) : null,
      email: from ? value(from, "email", item.email, containsAddress) : null,
      linkedin: from ? value(from, "linkedin", item.linkedin, containsAddress) : null,
      github: from ? value(from, "github", item.github, containsAddress) : null,
    };
    return { ...contacts, origin: from && hasFacts(contacts) ? originOf(from) : null };
  }

  function mapLanguages(): NonNullable<CandidateProfile["languages"]> {
    return cv.languages.flatMap((item, i) => {
      const from = check("P-08", `/languages/${i}`, item);
      if (!from) return [];
      const level = value(from, "level", item.level, containsLevel) as NonNullable<CandidateProfile["languages"]>[number]["level"] | null;
      if (level === null) {
        unmapped.push({ block: "P-08", place: from.at, reason: "no CEFR level: the candidate is asked", text: from.quote });
        warnings.push(`${item.name}: the CV gives no CEFR level, so the language is not in the profile`);
        return [];
      }
      if (!named(from.quote, item.name)) warnings.push(`${item.name}: the quote names the language in another way, check it`);
      return [{ name: item.name, level, origin: originOf(from) }];
    });
  }

  const person = mapPerson();
  const search = mapSearch();
  const contacts = mapContacts();
  const jobs = cv.jobs.flatMap(mapJob);
  const projects = mapSideProjects();
  const profile: CandidateProfile = {
    schema_version: PROFILE_VERSION,
    meta: { sources: [source], updated_at: updatedAt },
    person,
    search,
    contacts,
    skills: nonEmpty(mapSkills()),
    achievements: nonEmpty(achievements),
    jobs: nonEmpty(jobs.sort((a, b) => (a.roles[0] && b.roles[0] ? byMostRecent(a.roles[0], b.roles[0]) : 0))),
    projects: nonEmpty(projects),
    period_notes: nonEmpty(
      cv.period_notes.flatMap((item, i) => {
        const from = check("P-07", `/period_notes/${i}`, item);
        if (!from || !hasRequired(from, "note", item.note)) return [];
        const covered = period(from, item.period);
        return covered ? [{ id: ids.next("note", slugify(item.note)), period: covered, note: item.note, origin: originOf(from) }] : [];
      }),
    ),
    languages: nonEmpty(mapLanguages()),
    education: {
      qualifications: nonEmpty(
        cv.qualifications.flatMap((item, i) => {
          const from = check("P-09", `/qualifications/${i}`, item);
          if (!from || !hasRequired(from, "title", item.title)) return [];
          return [
            {
              title: item.title,
              institution: value(from, "institution", item.institution),
              year: value(from, "year", item.year, containsDate),
              origin: originOf(from),
            },
          ];
        }),
      ),
      certifications: nonEmpty(
        cv.certifications.flatMap((item, i) => {
          const from = check("P-09", `/certifications/${i}`, item);
          if (!from || !hasRequired(from, "name", item.name)) return [];
          return [
            {
              name: item.name,
              issuer: value(from, "issuer", item.issuer),
              year: value(from, "year", item.year, containsDate),
              origin: originOf(from),
            },
          ];
        }),
      ),
    },
    hobbies: nonEmpty(
      cv.hobbies.flatMap((item, i) => {
        const from = check("P-10", `/hobbies/${i}`, item);
        if (!from || !hasRequired(from, "name", item.name)) return [];
        return [{ name: item.name, relevance: value(from, "relevance", item.relevance), origin: originOf(from) }];
      }),
    ),
    // Decisions are made in the chat, a CV has none.
    decisions: null,
  };

  cv.unmapped.forEach(({ block, reason, text: passageText }, i) => {
    const place = `/unmapped/${i}`;
    if (contains(text, passageText)) unmapped.push({ block, place, reason, text: passageText });
    else dropped.push({ block, place, reason: "not in the text of the CV", text: passageText });
  });
  return { profile, unmapped, dropped, warnings };
}

const hasFacts = (block: object): boolean => Object.values(block).some((fact) => fact !== null);

/** The contract has no empty lists: an empty list is null. */
function nonEmpty<T>(items: T[]): T[] | null {
  return items.length > 0 ? items : null;
}
