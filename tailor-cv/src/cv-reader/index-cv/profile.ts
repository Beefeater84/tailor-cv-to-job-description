// Maps the parts of an index CV to the candidate profile. Only what the source says: everything else is null, and text
// with no place in the profile goes to `unmapped`. The mapping is described in `tailor-cv/README.md`, "CV reader".
import { PROFILE_VERSION } from "../../contract/index.ts";
import type {
  Achievement,
  CandidateProfile,
  Contacts,
  Job,
  Origin,
  Person,
  ProfileSource,
  Search,
  SideProject,
  Skill,
} from "../../contract/index.ts";
import type { BlockId, UnmappedText } from "../coverage.ts";
import { IdAllocator, slugify } from "../../profile/ids.ts";
import { byMostRecent } from "../../profile/month.ts";
import { readFaqItem, sameName } from "./document.ts";
import type { IndexCvDocument, Leftover, ProjectPage } from "./document.ts";
import { isLeadIn, itemText, joinLines, parseBlocks, plainText, sectionMarkdown } from "./markdown.ts";
import type { Section } from "./markdown.ts";
import { mergePeriods, parsePeriod, parseRoles } from "./period.ts";
import type { DatedTitle } from "./period.ts";

export interface MappedProfile {
  profile: CandidateProfile;
  unmapped: UnmappedText[];
  warnings: string[];
}

const LEVELS = /^(?:intern|trainee|junior|mid-level|senior|principal)$/i;
/** Words that are a level only before a profession: not in "Lead Generation Manager" or "Middle Office Analyst". */
const MAYBE_LEVELS = /^(?:lead|middle|staff)$/i;
const NOT_AFTER_LEVEL = /^(?:gen|generation|market|office|school)$/i;
const PROFESSION =
  /^(?:administrator|analyst|architect|designer|developer|devops|engineer|programmer|researcher|scientist|sre|tester|writer)$/i;

/** Splits the level off a job title. When it is not clear that the first word is a level, the title stays whole. */
function splitLevel(title: string): { level: string | null; title: string } {
  const words = title.split(/\s+/);
  let count = 0;
  while (count < words.length - 1) {
    const [word = "", next = ""] = words.slice(count);
    const clear = LEVELS.test(word);
    const likely = MAYBE_LEVELS.test(word) && !NOT_AFTER_LEVEL.test(next) && PROFESSION.test(words.at(-1) ?? "");
    if (!clear && !likely) break;
    count++;
  }
  return { level: words.slice(0, count).join(" ") || null, title: words.slice(count).join(" ") };
}

const WORK_FORMATS: Record<string, "on_site" | "hybrid" | "remote"> = {
  "on-site": "on_site",
  onsite: "on_site",
  "on site": "on_site",
  office: "on_site",
  hybrid: "hybrid",
  remote: "remote",
};

const LEFTOVER_BLOCKS: Record<Leftover["part"], BlockId> = {
  page: "P-06",
  project_entry: "P-06",
  skill_entry: "P-04",
  skill_line: "P-04",
};

/** The section name without the part after a dash: "What I did well — Hub" is "what i did well". */
const sectionName = (section: Section): string => sameName(section.heading.split(/\s+[—–-]\s+/)[0] ?? "");
const isResults = (section: Section): boolean => /^results?$/.test(sectionName(section));

/** The work formats of "Remote or hybrid"; null when any part of the text is not a known format. */
function readWorkFormats(text: string): NonNullable<Search["work_formats"]> | null {
  const formats = text
    .split(/\s*(?:,|\/|&|\+|\bor\b|\band\b)\s*/i)
    .filter((part) => part !== "")
    .map((part) => WORK_FORMATS[part.toLowerCase()]);
  const known = formats.filter((format) => format !== undefined);
  return known.length > 0 && known.length === formats.length ? [...new Set(known)] : null;
}

/** The kind of a project outside jobs, from what the source says about it; null for work at a company or for clients. */
function sideProjectKind(page: ProjectPage): SideProject["kind"] | null {
  const company = page.facts.Company ?? "";
  if (/\(open[- ]source(?: project)?\)/i.test(company)) return "open_source";
  if (/\((?:study|course|university)(?: project)?\)/i.test(company)) return "study";
  if (/\((?:pet|side|personal|own)(?: project)?\)/i.test(company)) return "own";
  return /^https?:\/\/\S+$/.test(company) || isSolo(page) ? "own" : null;
}

const isSolo = (page: ProjectPage): boolean => /^solo(?: project)?$/i.test(page.facts.Team ?? "");

/** The address of a project whose company is a site: the URL itself, or the link in the text to the home page of the site. */
function projectLink(page: ProjectPage): string | null {
  const site = (page.facts.Company ?? "").replace(/\s*\(.*\)$/, "");
  if (/^https?:\/\/\S+$/.test(site)) return site;
  const host = (name: string): string => name.toLowerCase().replace(/^www\./, "");
  for (const [url] of page.raw.matchAll(/https?:\/\/[^\s()<>\]]+/g)) {
    if (!URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (host(parsed.hostname) === host(site) && parsed.pathname === "/") return url;
  }
  return null;
}

/** A piece of a "Results" or "What I did well" section with the lines that say where it is. */
interface Unit {
  result: string;
  how: string | null;
  quote: string;
}

interface Units {
  units: Unit[];
  /** Markdown for the project context: what is not a result. */
  rest: string;
}

const LEARNED = /^(?:what (?:i|we)(?:['’]ve| have)? learn(?:ed|t)|lessons?(?: (?:i |we )?learn(?:ed|t))?)$/i;

/** Whether the text is named as a lesson: by itself ("What I learned:") or by its label ("**Lesson learned:** …"). */
function isLesson(markdown: string): boolean {
  const text = plainText(markdown.replace(/^([-*+]|\d+[.)])\s+/, ""));
  const label = /^\*\*(.+?)\*\*/.exec(markdown.replace(/^([-*+]|\d+[.)])\s+/, ""))?.[1];
  return [label, text.split(":")[0]].some((name) => name !== undefined && LEARNED.test(name.replace(/[:.]$/, "").trim()));
}

/** The heading with the texts under it; empty when there are no texts. */
const underHeading = (section: Section, texts: string[]): string => {
  const own = texts.filter((text) => text !== "");
  return own.length > 0 ? [section.line, ...own].join("\n\n") : "";
};

/**
 * Every list item and paragraph is one unit. A lead-in line ("Launched in May. So far:") may hold facts of its own: it
 * goes to the context and to the quote of the items after it. Lessons are context, not results.
 */
function blockUnits(section: Section, path: string[]): { units: Unit[]; rest: string[] } {
  const units: Unit[] = [];
  const rest: string[] = [];
  let leadIn: string[] = [];
  let lessons = false;
  const blocks = parseBlocks(section.lines);
  blocks.forEach((block, i) => {
    if (isLeadIn(block, blocks[i + 1])) {
      leadIn = [block.raw];
      lessons = isLesson(block.raw);
      rest.push(block.raw);
      return;
    }
    if (block.kind === "text") {
      leadIn = [];
      lessons = false;
    }
    if (lessons || isLesson(block.raw)) {
      rest.push(block.raw);
      return;
    }
    const result = block.kind === "item" ? itemText(block.raw) : plainText(block.raw);
    if (result !== "") units.push({ result, how: null, quote: [...path, ...leadIn, block.raw].join("\n") });
  });
  return { units, rest };
}

function resultUnits(section: Section, path: string[] = []): Units {
  if (LEARNED.test(section.heading)) return { units: [], rest: sectionMarkdown(section) };
  const here = [...path, section.line ?? ""];
  const own = blockUnits(section, here);
  const children = section.children.map((child) => resultUnits(child, here));
  return {
    units: [...own.units, ...children.flatMap((child) => child.units)],
    rest: underHeading(section, [...own.rest, ...children.map((child) => child.rest)]),
  };
}

/** "What I did well": each subsection is one achievement, its heading the result and its text the "how". */
function didWellUnits(section: Section): Units {
  const line = section.line ?? "";
  if (section.children.length === 0) return resultUnits(section);
  const children = section.children.map((child): Units => {
    if (isResults(child) || LEARNED.test(child.heading)) return resultUnits(child, [line]);
    const how = plainText(sectionMarkdown({ ...child, line: null })) || null;
    return { units: [{ result: plainText(child.heading), how, quote: `${line}\n${child.line ?? ""}` }], rest: "" };
  });
  return {
    units: children.flatMap((child) => child.units),
    rest: underHeading(section, [joinLines(section.lines), ...children.map((child) => child.rest)]),
  };
}

/** The list items of a section as duties; the text around the list stays Markdown. */
function readDuties(section: Section): { duties: string[]; rest: string } {
  const blocks = parseBlocks(section.lines);
  const rest = blocks.filter((block) => block.kind === "text").map((block) => block.raw);
  return {
    duties: blocks.filter((block) => block.kind === "item").map((block) => itemText(block.raw)),
    rest: rest.length > 0 ? [section.line, ...rest].join("\n\n") : "",
  };
}

interface PageContent {
  context: string | null;
  duties: string[];
  units: Unit[];
}

/** Sorts the sections of a project into duties, achievements and context; an unknown section is context. */
function readContent(page: ProjectPage, options: { withDuties: boolean; facts: string[] }): PageContent {
  const context = [options.facts.join("\n"), page.preface];
  const duties: string[] = [];
  const units: Unit[] = [];
  for (const section of page.sections) {
    const name = sectionName(section);
    if (name === "context") {
      context.push(sectionMarkdown({ ...section, line: null }));
    } else if (isResults(section)) {
      const read = resultUnits(section);
      units.push(...read.units);
      context.push(read.rest);
    } else if (name === "what i did well") {
      const read = didWellUnits(section);
      units.push(...read.units);
      context.push(read.rest);
    } else if (
      options.withDuties &&
      section.children.length === 0 &&
      (name === "what i did" || name === "responsibilities")
    ) {
      const read = readDuties(section);
      duties.push(...read.duties);
      context.push(read.rest);
    } else {
      context.push(sectionMarkdown(section));
    }
  }
  context.push(page.related);
  return { context: context.filter((part) => part !== "").join("\n\n") || null, duties, units };
}

/** Maps a parsed index CV to the profile. The result is not validated here. */
export function mapDocument(document: IndexCvDocument, source: ProfileSource): MappedProfile {
  const ids = new IdAllocator();
  const unmapped: UnmappedText[] = [];
  const warnings: string[] = [...document.warnings];
  const quoted = (quote: string): Origin => ({ kind: "source_cv", source: source.id, quote, date: null });
  const leave = (block: BlockId | null, place: string, reason: string, text: string): void => {
    unmapped.push({ block, place, reason, text });
  };

  for (const { part, place, text } of document.leftovers) {
    leave(LEFTOVER_BLOCKS[part], place, "not in the index CV format", text);
    warnings.push(`${place}: text not in the index CV format, kept in "unmapped"`);
  }

  // Projects: each section is a project inside a job, or one outside jobs.
  const jobs = new Map<string, Job>();
  const projects: SideProject[] = [];
  const achievements: Achievement[] = [];
  const projectIds = new Map<string, string>();
  const pageSkills = new Map<string, { name: string; evidence: string[]; lines: { text: string; raw: string }[] }>();
  /** The jobs' roles with the line each comes from, for the current title. */
  const heldRoles: (DatedTitle & { line: string })[] = [];
  const entries = [...document.projects];

  for (const page of document.pages) {
    const at = entries.findIndex((entry) => entry.label === page.label);
    const slug = at < 0 ? null : (entries.splice(at, 1)[0]?.slug ?? null);
    if (slug === null) warnings.push(`${page.label}: not in the "Projects" list of the index`);

    const split = page.label.lastIndexOf(" @ ");
    const inLabel = split < 0 ? null : page.label.slice(split + 3);
    page.facts.Company ??= inLabel;
    const { Company: company, Role: role, Team: team, "Main result": mainResult } = page.facts;
    const suffix = ` @ ${company}`;
    const name = page.label.endsWith(suffix)
      ? page.label.slice(0, -suffix.length)
      : split < 0
        ? page.label
        : page.label.slice(0, split);
    const period = page.facts.Period === null ? null : parsePeriod(page.facts.Period);
    const kind = sideProjectKind(page);

    if (kind === null && (company === null || role === null || period === null)) {
      const absent = Object.entries({ company, role, period }).flatMap(([key, value]) => (value === null ? [key] : []));
      const reason = `a job needs a company, a role and a period; missing or not readable: ${absent.join(", ")}`;
      leave("P-06", page.label, reason, page.raw);
      warnings.push(`${page.label}: the project is not in the profile: ${reason}`);
      continue;
    }
    if (period === null && page.facts.Period !== null) {
      leave("P-07", page.label, "the period is not readable", page.facts.Period);
      warnings.push(`${page.label}: the period is not readable`);
    }

    const id = ids.next("prj", slugify(slug ?? name));
    if (slug !== null) projectIds.set(slug, id);
    const origin = quoted([page.h1, ...page.factLines].join("\n"));
    let units: Unit[];

    if (kind === null && company !== null && role !== null && period !== null) {
      const { roles, readable } = parseRoles(role, period);
      if (!readable) warnings.push(`${page.label}: the dates in the role are not readable, the line is one role: ${role}`);
      const content = readContent(page, {
        withDuties: roles.length === 1,
        facts: team === null ? [] : [`Team: ${team}`],
      });
      units = content.units;
      const key = sameName(company);
      let job = jobs.get(key);
      const jobQuote = page.factLines.filter((line) => /^- (Company|Period|Role):/.test(line));
      if (!job) {
        job = {
          id: ids.next("job", slugify(company.replace(/\s*\(.*\)$/, "") || company)),
          company,
          industry: null,
          market_types: null,
          roles: [],
          projects: [],
          // The company may be only in the heading.
          origin: quoted([...(jobQuote.some((line) => line.startsWith("- Company:")) ? [] : [page.h1]), ...jobQuote].join("\n")),
        };
        jobs.set(key, job);
      } else {
        job.origin = quoted(`${job.origin.quote}\n${jobQuote.join("\n")}`);
      }
      const roleLine = page.factLines.find((line) => line.startsWith("- Role:")) ?? "";
      for (const held of roles) {
        heldRoles.push({ ...held, line: roleLine });
        addRole(job, held, content.duties);
      }
      job.projects.push({ id, name, context: content.context, role, period, origin });
      // The main result of a project outside jobs is its `result`; a job has no such field.
      if (mainResult !== null) {
        const quote = page.factLines.find((line) => line.startsWith("- Main result:")) ?? mainResult;
        units = [{ result: plainText(mainResult), how: null, quote }, ...units];
      }
    } else {
      const facts = page.factLines.filter((line) => /^- (Role|Team):/.test(line));
      const content = readContent(page, { withDuties: false, facts });
      units = content.units;
      projects.push({
        id,
        name,
        kind: kind ?? "own",
        context: content.context,
        period,
        result: mainResult === null ? null : plainText(mainResult),
        link: projectLink(page),
        origin,
      });
    }

    const projectSlug = id.replace(/^prj-/, "");
    for (const unit of units) {
      achievements.push({
        id: ids.next("ach", `${projectSlug}-${slugify(unit.result, 6)}`),
        project: id,
        result: unit.result,
        // A result often has several numbers; which one is its measure is for the candidate or the agent to say.
        number: null,
        number_context: null,
        measure: null,
        contribution: isSolo(page) ? "own" : null,
        own_part: null,
        how: unit.how,
        ai_involved: null,
        origin: quoted(unit.quote),
      });
    }

    for (const { name: skill, text, raw } of page.skills) {
      const known = pageSkills.get(sameName(skill)) ?? { name: skill, evidence: [], lines: [] };
      if (!known.evidence.includes(id)) known.evidence.push(id);
      known.lines.push({ text, raw });
      pageSkills.set(sameName(skill), known);
    }
  }

  for (const entry of entries) {
    leave("P-06", "Projects", "the project has no section of its own", entry.raw);
    warnings.push(`${entry.label}: in the "Projects" list, but has no section of its own`);
  }

  return {
    profile: {
      schema_version: PROFILE_VERSION,
      meta: { sources: [source], updated_at: source.read_at },
      person: mapPerson(),
      ...mapHeader(),
      skills: orNull(mapSkills()),
      achievements: orNull(achievements),
      jobs: orNull([...jobs.values()]),
      projects: orNull(projects),
      period_notes: null,
      languages: null,
      education: { qualifications: null, certifications: null },
      hobbies: null,
      decisions: null,
    },
    unmapped,
    warnings,
  };

  /** The title and the level come from the most recent job; the role in the header is how the candidate presents themself. */
  function mapPerson(): Person {
    const current = heldRoles.sort(byMostRecent)[0];
    const { level, title } = current ? splitLevel(current.title) : { level: null, title: null };
    if (document.headline !== null) {
      leave(null, "Header", "the header role is a self-description, not the title of a job", document.headline);
    }
    return { name: document.name, title, level, origin: quoted([document.h1, ...(current ? [current.line] : [])].join("\n")) };
  }

  /** Contacts, location and work format from the line under the name; relocation from the FAQ. */
  function mapHeader(): { search: Search; contacts: Contacts } {
    const search: Search = {
      target_roles: null,
      apply_locations: null,
      relocation: null,
      region: null,
      work_formats: null,
      current_city: null,
      time_zone: null,
      origin: null,
    };
    const contacts: Contacts = { phone: null, email: null, linkedin: null, github: null, origin: null };
    const line = document.contactLine;
    const searchQuotes: string[] = [];

    (line?.split(" · ") ?? []).forEach((part, i) => {
      const link = /^\[(.+)\]\((\S+)\)$/.exec(part.trim());
      const [, label = "", url = ""] = link ?? [];
      const host = URL.canParse(url) ? new URL(url).hostname : "";
      const keep = (field: "phone" | "email" | "linkedin" | "github", value: string): void => {
        if (contacts[field] === null) contacts[field] = value;
        else if (contacts[field] !== value) leave("P-03", "Header", `a second ${field}; the profile holds one`, part.trim());
      };
      if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) keep("email", url.slice("mailto:".length));
      // The number as the candidate writes it, unless the link has another text ("Phone").
      else if (/^tel:.*\d/.test(url)) keep("phone", /\d{3}/.test(label.replace(/\D/g, "")) ? label : url.slice("tel:".length));
      else if (/(^|\.)linkedin\.com$/.test(host)) keep("linkedin", url);
      else if (/(^|\.)github\.com$/.test(host)) keep("github", url);
      else if (link) leave("P-03", "Header", `the contact "${label}" has no field in the profile or is not readable`, part);
      // The location comes first in the format, but a header may have only the work format.
      else if (i === 0 && !/\b(?:remote|hybrid|on-?site|office)\b/i.test(part)) search.current_city = part.trim();
      else {
        const formats = search.work_formats === null ? readWorkFormats(part.trim()) : null;
        if (formats) search.work_formats = formats;
        else leave("P-02", "Header", "not a known work format", part.trim());
      }
    });
    if (line !== null && (search.current_city || search.work_formats)) searchQuotes.push(line);
    if (line !== null && (contacts.phone || contacts.email || contacts.linkedin || contacts.github)) contacts.origin = quoted(line);
    if (line === null) warnings.push("The header has no line with the location and contacts");

    for (const raw of document.preface) leave(null, "Header", "no block of the profile holds this text", raw);
    for (const raw of document.faq) {
      const item = readFaqItem(raw);
      if (item && search.relocation === null && /\brelocat/i.test(item.question)) {
        search.relocation = `${item.question} ${item.answer}`;
        searchQuotes.push(raw);
      } else {
        leave(null, "FAQ", "a free answer; the reader maps only the question about relocation", raw);
      }
    }
    for (const section of document.otherSections) {
      const summary = sameName(section.heading) === "summary";
      const reason = summary
        ? "free text; the tailored CV has its own summary. It may name the roles the candidate looks for"
        : "the section is not in the index CV format";
      leave(null, section.heading, reason, sectionMarkdown(section));
      if (!summary) warnings.push(`${section.heading}: the section is not in the index CV format, kept in "unmapped"`);
    }

    if (searchQuotes.length > 0) search.origin = quoted(searchQuotes.join("\n"));
    return { search, contacts };
  }

  /** The skills of the index with their evidence, then the skills only a project section has. */
  function mapSkills(): Skill[] {
    const merged = new Map<string, { name: string; evidence: Set<string>; quotes: string[] }>();
    const skillOf = (name: string): { name: string; evidence: Set<string>; quotes: string[] } => {
      const skill = merged.get(sameName(name)) ?? { name, evidence: new Set(), quotes: [] };
      merged.set(sameName(name), skill);
      return skill;
    };
    for (const entry of document.skills) {
      const skill = skillOf(entry.name);
      skill.quotes.push(entry.raw);
      for (const { slug } of entry.evidence) {
        const id = projectIds.get(slug);
        if (id !== undefined) skill.evidence.add(id);
        else warnings.push(`${entry.name}: the evidence points to "${slug}", a project that is not in the profile`);
      }
      if (entry.evidence.length === 0) warnings.push(`${entry.name}: the skill has no readable evidence in the index`);
    }
    for (const { name, evidence, lines } of pageSkills.values()) {
      const skill = skillOf(name);
      for (const id of evidence) skill.evidence.add(id);
      for (const { text, raw } of lines) if (!skill.quotes.join("\n").includes(text)) skill.quotes.push(raw);
    }
    return [...merged.values()].map(({ name, evidence, quotes }) => ({
      id: ids.next("skill", slugify(name)),
      name,
      kind: null,
      evidence: orNull([...evidence]),
      origin: quoted(quotes.join("\n")),
    }));
  }
}

/** Adds a role to a job. The same title in overlapping periods is one role, in whatever order the pages come. */
function addRole(job: Job, held: DatedTitle, duties: string[]): void {
  let period = held.period;
  const merged: string[] = [];
  const others = job.roles.filter((role) => {
    const both = sameName(role.title) === sameName(held.title) ? mergePeriods(role.period, period) : null;
    if (both === null) return true;
    period = both;
    merged.push(...(role.duties ?? []));
    return false;
  });
  others.push({ title: held.title, period, description: null, duties: orNull([...merged, ...duties]) });
  job.roles = others.sort(byMostRecent);
}

/** The contract has no empty lists: an empty list is null. */
function orNull<T>(items: T[]): T[] | null {
  return items.length > 0 ? items : null;
}
