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
import { IdAllocator, slugify } from "../../profile/ids.ts";
import { byMostRecent } from "../../profile/month.ts";
import {
  contains,
  CvText,
  hasAddress,
  hasPhone,
  inside,
  isNegated,
  languageLevels,
  namesSkill,
  namesWorkFormat,
  normalizeText,
  overlaps,
} from "./backing.ts";
import type { Span } from "./backing.ts";
import type { AchievementItem, ExtractedCv, JobItem, RoleItem } from "./blocks.ts";
import { findPeriod, parseDates } from "./dates.ts";
import type { DateItem, PeriodCheck } from "./dates.ts";
import type { HiddenText } from "./hidden-text.ts";
import { belongsToTitle, best, isHeading, pairs, Sections, worst } from "./sections.ts";
import type { Anchor, Side, Verdict } from "./sections.ts";

export interface BuiltProfile {
  profile: CandidateProfile;
  unmapped: UnmappedText[];
  dropped: UnmappedText[];
  warnings: string[];
}

/** Whether the quotes of an item show a value. */
type Shows = (from: Checked, value: string) => boolean;
const named: Shows = (from, value) => contains(from.quote, value, { ignoreCase: true });

/** An item whose quotes are all in the text. */
interface Checked {
  block: BlockId;
  /** JSON pointer in the agent's output. */
  at: string;
  /** The quotes as the agent gave them. Values are checked against them. */
  quote: string;
  /** Every place of the quotes in the text. */
  spans: Span[];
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

export function buildProfile(
  cv: ExtractedCv,
  options: { text: string; source: ProfileSource; updatedAt: string; hidden: HiddenText[] },
): BuiltProfile {
  const { source, updatedAt } = options;
  const text = new CvText(options.text);
  const dates = parseDates(text.text);
  const hidden = options.hidden.flatMap((run) => text.find(run.text));
  const ids = new IdAllocator();
  const unmapped: UnmappedText[] = [];
  const dropped: UnmappedText[] = [];
  const warnings: string[] = [];
  const achievements: Achievement[] = [];
  /** The profile id of each ref with all the text of its job or project, to check where a skill was used. */
  const units = new Map<string, { id: string; text: string }>();
  /** Facts whose job the layout does not show, by the name of the job. */
  const unclear = new Map<string, string[]>();
  const allTitles = cv.jobs.flatMap((job) => job.roles.flatMap((role) => placesIn(role.quotes, role.title)));
  // "Developer" inside "Senior Developer" is not the place of the title "Developer".
  const isWhole = (place: Span): boolean =>
    !allTitles.some((other) => other.start <= place.start && place.end <= other.end && other.end - other.start > place.end - place.start);
  const roleTitles = allTitles.filter(isWhole);
  const sections = new Sections(text, anchorsOf(cv, text), roleTitles);
  const titleSide = sections.side(roleTitles);
  const dateSide = sections.side(
    cv.jobs.flatMap((job) => job.roles.flatMap((role) => (role.period ? datesIn(role.quotes, role.period) : []))),
  );

  /** The quote of an origin is the whole lines, so that what stands around the words is seen with them. */
  const originOf = ({ spans }: Pick<Checked, "spans">): Origin => ({
    kind: "source_cv",
    source: source.id,
    quote: text.wholeLines(spans),
    date: null,
  });
  const dropItem = (block: BlockId, at: string, reason: string, item: unknown): null => {
    dropped.push({ block, place: at, reason, text: JSON.stringify(item) });
    return null;
  };
  const dropValue = (from: Checked, key: string, reason: string, content: string): null => {
    dropped.push({ block: from.block, place: `${from.at}/${key}`, reason, text: content });
    return null;
  };
  const doubt = (name: string, fact: string): void => {
    unclear.set(name, [...(unclear.get(name) ?? []), fact]);
  };

  function placesIn(quotes: string[], value: string): Span[] {
    const spans = quotes.flatMap((quote) => text.find(quote));
    return text.find(value, { ignoreCase: true }).filter((place) => inside(place, spans));
  }

  function datesIn(quotes: string[], period: Period): Span[] {
    return findPeriod(text.text, dates, quotes.flatMap((quote) => text.find(quote)), period).found ?? [];
  }

  /** Checks the quotes of an item; null, and the item is dropped, when one of them is not in the text. */
  function check(block: BlockId, at: string, item: { quotes: string[] }): Checked | null {
    const absent = item.quotes.filter((quote) => text.find(quote).length === 0);
    if (absent.length > 0) {
      return dropItem(block, at, `not in the text of the CV: ${absent.map((quote) => JSON.stringify(quote)).join(", ")}`, item);
    }
    const spans = item.quotes.flatMap((quote) => text.find(quote));
    if (item.quotes.some((quote) => text.find(quote).every((span) => hidden.some((run) => overlaps(run, span))))) {
      warnings.push(`${at}: the quote is text a reader of the PDF does not see: ${JSON.stringify(item.quotes.join(" / "))}`);
    }
    return { block, at, item, spans, quote: [...new Set(item.quotes)].join("\n") };
  }

  /** An optional value: null when its quote does not show it. */
  function value<T extends string>(from: Checked, key: string, content: T | null, shows: Shows = named): T | null {
    if (content === null || shows(from, content)) return content;
    return dropValue(from, key, "the quotes of the item do not show it", content);
  }

  /** A value the item cannot be without: the whole item is dropped when its quote does not show it. */
  function hasRequired(from: Checked, key: string, content: string): boolean {
    if (named(from, content)) return true;
    dropItem(from.block, from.at, `the quotes of the item do not show its ${key} "${content}"`, from.item);
    return false;
  }

  function values(from: Checked, key: string, contents: string[]): string[] | null {
    return nonEmpty(contents.filter((content, i) => value(from, `${key}/${i}`, content) !== null));
  }

  /** The dates of a project: null when no one range of its quotes gives them. */
  function period(from: Checked, content: Period | null): Period | null {
    if (content === null) return null;
    const read = findPeriod(text.text, dates, from.spans, content);
    if (read.found) {
      if (read.uncertain) warnings.push(`${from.at}/period: the dates can be read in two ways, check them`);
      return content;
    }
    return notRead(from, `${from.at}/period`, read, content);
  }

  /** Dates the text contradicts are dropped; dates the code cannot read are a question for the candidate. */
  function notRead(from: Checked, place: string, read: { unreadable: boolean; reason: string }, item: unknown): null {
    if (!read.unreadable) return dropItem(from.block, place, read.reason, item);
    unmapped.push({
      block: from.block,
      place,
      reason: `${read.reason}. Ask the candidate for the dates; the quote is ${JSON.stringify(from.quote)}`,
      text: JSON.stringify(item),
    });
    warnings.push(`${place}: ${read.reason}, ask the candidate`);
    return null;
  }

  /** Whether text stands under the job or project it is given to. */
  function belongs(places: Span[], owner: { ref: string; name: string }): Verdict {
    return best(
      places.map((place) => {
        const verdict = sections.belongs(place, owner.ref);
        // A line that names the job itself, for example in a list of achievements.
        const around = sections.inParagraph(place) ? text.slice(place) : text.wholeLines([place]);
        return verdict !== "ok" && contains(around, owner.name, { ignoreCase: true }) ? "ok" : verdict;
      }),
    );
  }

  /** Longer text (a duty, a context) is its own quote: it, or each of its lines, must be in the CV under its owner. */
  function passage(from: Checked, key: string, content: string | null, owner: { ref: string; name: string }): string | null {
    if (content === null) return null;
    let parts = [text.find(content)];
    if (parts[0]?.length === 0) {
      const lines = content.split("\n").filter((line) => line.trim() !== "");
      parts = lines.map((line) => text.find(line.replace(/^\s*[-*]\s+/, "")));
    }
    if (parts.length === 0 || parts.some((places) => places.length === 0)) {
      return dropValue(from, key, "not in the text of the CV", content);
    }
    const verdict = worst(parts.map((places) => belongs(places, owner)));
    if (verdict === "wrong") return dropValue(from, key, `it stands under another job in the CV, not under "${owner.name}"`, content);
    if (verdict === "unclear") doubt(owner.name, `${from.at}/${key}`);
    return content;
  }

  function addAchievements(items: AchievementItem[], at: string, project: string, owner: { ref: string; name: string }): string[] {
    return items.flatMap((item, i) => {
      const from = check("P-05", `${at}/achievements/${i}`, item);
      if (!from || !hasRequired(from, "result", item.result)) return [];
      const verdict = belongs(placesIn(item.quotes, item.result), owner);
      if (verdict === "wrong") {
        dropItem("P-05", from.at, `it stands under another job in the CV, not under "${owner.name}"`, item);
        return [];
      }
      if (verdict === "unclear") doubt(owner.name, from.at);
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

  /** Whether a title and its dates stand under their job and with each other; `reason` says what the CV shows instead. */
  function placeRole(job: JobItem, item: RoleItem, spans: Span[], periods: Span[]): { verdict: Verdict; reason: string } {
    const line = (span: Span): number => text.lineAt(span.start);
    const own = (span: Span, side: Side): Verdict => sections.belongs(span, job.ref, side);
    // Every title of the job, and every range that may be the dates of one.
    const titles = job.roles.flatMap((role) => placesIn(role.quotes, role.title)).filter(isWhole);
    const ranges = dates.filter((date) => date.readings.some(({ to }) => to !== null) && own(date, dateSide) !== "wrong");
    const together = (title: Span, date: Span): Verdict => {
      if (isRightAfter(title, date)) return "ok";
      if (titles.some((other) => other.start !== title.start && isRightAfter(other, date))) return "wrong";
      // Lines mean nothing in a paragraph of jobs, and which job the places are of is checked by itself.
      if (sections.inParagraph(title) || sections.inParagraph(date)) return job.roles.length === 1 ? "ok" : "unclear";
      if (line(title) === line(date)) {
        const [from, to] = [Math.min(title.end, date.end), Math.max(title.start, date.start)];
        return ranges.some((range) => range.start >= from && range.end <= to) ? "unclear" : "ok";
      }
      if (job.roles.length === 1 && !ranges.some((range) => line(range) === line(title))) return "ok";
      return pairs(line(title), line(date), [...new Set(titles.map(line))], ranges.map(line));
    };
    const places = text.find(item.title, { ignoreCase: true }).filter((place) => inside(place, spans));
    const whole = places.filter(isWhole);
    const titlePlaces = whole.length > 0 ? whole : places;
    const verdict = best(
      titlePlaces.flatMap((title) =>
        periods.map((date) => worst([own(title, titleSide), own(date, dateSide), together(title, date)])),
      ),
    );
    const elsewhere = (found: Span[], side: Side): boolean => found.every((place) => own(place, side) === "wrong");
    const reason = elsewhere(titlePlaces, titleSide)
      ? `the title "${item.title}" stands with another job in the CV, not with "${job.company}"`
      : elsewhere(periods, dateSide)
        ? `the dates of "${item.title}" stand with another job in the CV, not with "${job.company}"`
        : `the dates given to "${item.title}" stand with another title or job in the CV`;
    return { verdict, reason };
  }

  /** One date beside the title or the company, "Intern at Dune Labs, 2007" or "2007: Intern", also when the quote has dates of other jobs. */
  function dateBeside(job: JobItem, item: RoleItem, spans: Span[]): Extract<PeriodCheck, { found: DateItem[] }> | null {
    const names = [item.title, job.company].flatMap((name) => text.find(name, { ignoreCase: true })).filter((place) => inside(place, spans));
    for (const date of dates.filter((date) => names.some((name) => isRightAfter(name, date) || isRightAfter(date, name)))) {
      const read = item.period && findPeriod(text.text, [date], spans, item.period);
      if (read?.found) return read;
    }
    return null;
  }

  /** "Title, 2020 - 2022" and "Title (2013)", also over the end of a line. */
  function isRightAfter(first: Span, second: Span): boolean {
    return first.end <= second.start && /^[\s,(|·:]*$/.test(text.text.slice(first.end, second.start));
  }

  function mapRole(job: JobItem, item: RoleItem, at: string): { role: Role; from: Checked } | null {
    const from = check("P-06", at, item);
    if (!from || !hasRequired(from, "title", item.title)) return null;
    if (item.period === null) {
      unmapped.push({ block: "P-06", place: at, reason: "a role needs a period, and the CV gives none", text: JSON.stringify(item) });
      warnings.push(`${item.title}: the role has no dates in the CV, so it is not in the profile`);
      return null;
    }
    // A quote may be a paragraph of several jobs: the dates of this one come first.
    const ownDates = dates.filter((date) => sections.belongs(date, job.ref, dateSide) !== "wrong");
    const ownRead = findPeriod(text.text, ownDates, from.spans.flatMap((span) => sections.clip(span, job.ref)), item.period);
    const read = ownRead.found ? ownRead : (dateBeside(job, item, from.spans) ?? findPeriod(text.text, dates, from.spans, item.period));
    if (!read.found) return notRead(from, at, read, item);
    if (read.uncertain) warnings.push(`${at}/period: the dates can be read in two ways, check them`);
    const { verdict, reason } = placeRole(job, item, from.spans, read.found);
    if (verdict === "wrong") return dropItem("P-06", at, reason, item);
    if (verdict === "unclear") doubt(job.company, at);
    const owner = { ref: job.ref, name: job.company };
    const role: Role = {
      title: item.title,
      period: item.period,
      description: passage(from, "description", item.description, owner),
      duties: nonEmpty(item.duties.filter((duty, i) => passage(from, `duties/${i}`, duty, owner) !== null)),
    };
    return { role, from };
  }

  function mapJob(item: JobItem, i: number): Job[] {
    const at = `/jobs/${i}`;
    const from = check("P-06", at, item);
    if (!from || !hasRequired(from, "company", item.company)) return [];
    const owner = { ref: item.ref, name: item.company };
    item.quotes.forEach((quote, j) => {
      if (belongs(text.find(quote), owner) !== "wrong") return;
      dropValue(from, `quotes/${j}`, `it stands under another job in the CV, not under "${item.company}"`, quote);
      from.spans = from.spans.filter((span) => !text.find(quote).some((place) => place.start === span.start && place.end === span.end));
      from.quote = item.quotes.filter((other) => other !== quote).join("\n");
    });
    if (item.roles.every((role) => role.period === null)) {
      unmapped.push({ block: "P-06", place: at, reason: "a job needs a period, and the CV gives none", text: JSON.stringify(item) });
      warnings.push(`${item.company}: the job has no dates in the CV, so it is not in the profile`);
      return [];
    }
    const roles = item.roles.flatMap((role, j) => mapRole(item, role, `${at}/roles/${j}`) ?? []);
    if (roles.length === 0) {
      const reason = "no role of the job can be kept, and a job needs one";
      // A role the candidate is asked about keeps its job open too.
      if (unmapped.some(({ place }) => place.startsWith(`${at}/roles/`))) {
        unmapped.push({ block: "P-06", place: at, reason, text: JSON.stringify(item) });
      } else dropItem("P-06", at, reason, item);
      warnings.push(`${item.company}: the job is not in the profile, because none of its roles can be kept`);
      return [];
    }
    from.quote = [...new Set([from.quote, ...roles.map((role) => role.from.quote)])].join("\n");
    from.spans = [...from.spans, ...roles.flatMap((role) => role.from.spans)];
    const id = ids.next("job", slugify(item.company));
    // Of a paragraph of several jobs only the part of this one shows where a skill was used.
    const ownText = from.spans.flatMap((span) => sections.clip(span, item.ref)).map((span) => text.slice(span));
    const used = [...ownText, ...roles.flatMap(({ role }) => [role.description ?? "", ...(role.duties ?? [])])];

    const projects = item.projects.flatMap((project, j): JobProject[] => {
      const place = `${at}/projects/${j}`;
      const own = check("P-06", place, project);
      if (!own || !hasRequired(own, "name", project.name)) return [];
      const verdict = belongs(placesIn(project.quotes, project.name), owner);
      if (verdict === "wrong") {
        dropItem("P-06", place, `it stands under another job in the CV, not under "${item.company}"`, project);
        return [];
      }
      if (verdict === "unclear") doubt(item.company, place);
      const projectId = ids.next("prj", slugify(project.name));
      const context = passage(own, "context", project.context, owner);
      const quotes = addAchievements(project.achievements, place, projectId, owner);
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
      used.push(...addAchievements(item.achievements, at, projectId, owner));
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
      const owner = { ref: item.ref, name: item.name };
      const context = passage(from, "context", item.context, owner);
      const quotes = addAchievements(item.achievements, from.at, id, owner);
      units.set(item.ref, { id, text: [from.quote, context ?? "", ...quotes].join("\n") });
      return [
        {
          id,
          name: item.name,
          kind: item.kind,
          context,
          period: period(from, item.period),
          result: value(from, "result", item.result),
          link: value(from, "link", item.link, address),
          origin: originOf(from),
        },
      ];
    });
  }

  function mapSkills(): Skill[] {
    const skills = new Map<string, { name: string; evidence: Set<string>; spans: Span[] }>();
    cv.skills.forEach((item, i) => {
      const from = check("P-04", `/skills/${i}`, item);
      if (!from) return;
      // An ordinary word in lower case is a skill only as an entry of a list, which the quote alone may not show.
      if (!contains(from.quote, item.name, { ignoreCase: true }) || !namesSkill(text.wholeLines(from.spans), item.name)) {
        dropItem("P-04", from.at, `the quotes of the item do not show its name "${item.name}"`, item);
        return;
      }
      const places = placesIn(item.quotes, item.name);
      if (places.length > 0 && places.every((place) => isNegated(text, place))) {
        warnings.push(`${item.name}: the CV may say that the candidate does not have the skill: ${JSON.stringify(text.wholeLines(places))}`);
      }
      const key = item.name.toLowerCase();
      const skill = skills.get(key) ?? { name: item.name, evidence: new Set(), spans: [] };
      skills.set(key, skill);
      skill.spans.push(...from.spans);
      item.used_in.forEach((ref, j) => {
        const unit = units.get(ref);
        if (unit && namesSkill(unit.text, item.name)) {
          skill.evidence.add(unit.id);
          return;
        }
        const reason = unit ? `the text of the job or project does not name "${item.name}"` : "the job or project is not in the profile";
        dropped.push({ block: "P-04", place: `${from.at}/used_in/${j}`, reason, text: ref });
      });
    });
    return [...skills.values()].map(({ name, evidence, spans }) => ({
      id: ids.next("skill", slugify(name)),
      name,
      kind: null,
      evidence: nonEmpty([...evidence]),
      origin: originOf({ spans }),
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
    if (person.title !== null && !cv.jobs.some((job) => job.roles.some((role) => contains(role.title, person.title ?? "", { ignoreCase: true })))) {
      warnings.push(`/person/title: "${person.title}" is not the title of a job, check it`);
    }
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
      work_formats: from ? nonEmpty(item.work_formats) : null,
      current_city: from ? value(from, "current_city", item.current_city) : null,
      time_zone: from ? value(from, "time_zone", item.time_zone) : null,
    };
    for (const format of from ? item.work_formats : []) {
      if (!namesWorkFormat(from?.quote ?? "", format)) warnings.push(`/search/work_formats: the quotes have no word for "${format}", check it`);
    }
    return { ...search, origin: from && hasFacts(search) ? originOf(from) : null };
  }

  function mapContacts(): CandidateProfile["contacts"] {
    const item = cv.contacts;
    const from = item && check("P-03", "/contacts", item);
    const contacts = {
      phone: from ? value(from, "phone", item.phone, phone) : null,
      email: from ? value(from, "email", item.email, address) : null,
      linkedin: from ? value(from, "linkedin", item.linkedin, address) : null,
      github: from ? value(from, "github", item.github, address) : null,
    };
    return { ...contacts, origin: from && hasFacts(contacts) ? originOf(from) : null };
  }

  function mapLanguages(): NonNullable<CandidateProfile["languages"]> {
    return cv.languages.flatMap((item, i) => {
      const from = check("P-08", `/languages/${i}`, item);
      if (!from) return [];
      const levels = languageLevels(text, from.spans, item.name);
      const ask = (reason: string, warning: string): [] => {
        unmapped.push({ block: "P-08", place: from.at, reason: `${reason}: the candidate is asked`, text: from.quote });
        warnings.push(`${item.name}: ${warning}, so the language is not in the profile`);
        return [];
      };
      if (levels === null) return ask("the quote does not name the language", "the quotes do not name it");
      if (item.level === null) return ask("no CEFR level", "the CV gives no CEFR level");
      const level = item.level as NonNullable<CandidateProfile["languages"]>[number]["level"];
      if (!levels.includes(level)) {
        const reason = `the CV does not give the level ${level} after the name of the language`;
        dropValue(from, "level", reason, level);
        return ask(reason, reason);
      }
      if (new Set(levels).size > 1) warnings.push(`${item.name}: the CV gives several levels (${levels.join(", ")}), check it`);
      return [{ name: item.name, level, origin: originOf(from) }];
    });
  }

  /** An institution, an issuer or a year: shown by the quotes, and next to the title it is given to. */
  function detail(from: Checked, key: string, content: string | null, title: string): string | null {
    if (content === null) return null;
    const line = (span: Span): number => text.lineAt(span.start);
    const isYear = key === "year";
    const places = isYear
      ? dates.filter(
          (date) =>
            from.spans.some((span) => overlaps(span, date)) &&
            date.readings.some(({ from: start, to }) => to !== "present" && (to ?? start).year === Number(content)),
        )
      : text.find(content, { ignoreCase: true }).filter((place) => inside(place, from.spans));
    if (places.length === 0) return dropValue(from, key, "the quotes of the item do not show it", content);
    const verdict = best(
      placesIn((from.item as { quotes: string[] }).quotes, title).flatMap((name) =>
        places.map((place) => {
          if (line(place) !== line(name) && sections.isJobLine(place)) return "wrong";
          const near = Math.abs(line(place) - line(name)) <= 3;
          return worst([near ? "ok" : "unclear", belongsToTitle(name, place, degreeTitles, isYear ? degreeYears : degreeIssuers)]);
        }),
      ),
    );
    if (verdict === "wrong") return dropValue(from, key, `it does not stand next to "${title}" in the CV`, content);
    if (verdict === "unclear") doubt(title, `${from.at}/${key}`);
    return content;
  }
  const degrees = [
    ...cv.qualifications.map(({ title, institution, quotes }) => ({ title, issuer: institution, quotes })),
    ...cv.certifications.map(({ name, issuer, quotes }) => ({ title: name, issuer, quotes })),
  ];
  const degreeTitles = degrees.flatMap((item) => placesIn(item.quotes, item.title));
  const degreeIssuers = degrees.flatMap((item) => (item.issuer ? placesIn(item.quotes, item.issuer) : []));
  const degreeSpans = degrees.flatMap((item) => item.quotes.flatMap((quote) => text.find(quote)));
  const degreeYears = dates.filter((date) => degreeSpans.some((span) => overlaps(span, date)));

  const address: Shows = (from, content) => hasAddress(text.wholeLines(from.spans), content);
  const phone: Shows = (from, content) => hasPhone(text.wholeLines(from.spans), content);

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
              institution: detail(from, "institution", item.institution, item.title),
              year: detail(from, "year", item.year, item.title),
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
              issuer: detail(from, "issuer", item.issuer, item.name),
              year: detail(from, "year", item.year, item.name),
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
    if (text.find(passageText).length > 0) unmapped.push({ block, place, reason, text: passageText });
    else dropped.push({ block, place, reason: "not in the text of the CV", text: passageText });
  });
  for (const [name, facts] of unclear) {
    warnings.push(`${name}: the layout does not show that these belong to it, check them: ${facts.join(", ")}`);
  }
  const left = uncoveredLines(cv, text);
  if (left.length > 0) {
    warnings.push(`${left.length} lines of the CV are in no quote, duty or "unmapped" entry:\n${left.map((line) => `  ${line}`).join("\n")}`);
    unmapped.push(...left.map((line) => ({ block: null, place: "cv.txt", reason: "the agent did not use this line", text: line })));
  }
  return { profile, unmapped, dropped, warnings };
}

/** The lines that name the jobs and projects. A name also found elsewhere counts where a title or dates are near it. */
function anchorsOf(cv: ExtractedCv, text: CvText): Anchor[] {
  const line = (position: number): number => text.lineAt(position);
  const places = (quotes: string[], name: string): Span[] => {
    const spans = quotes.flatMap((quote) => text.find(quote));
    return text.find(name, { ignoreCase: true }).filter((place) => inside(place, spans));
  };
  const anchors = (key: string, kind: Anchor["kind"], found: Span[]): Anchor[] =>
    found.map(({ start, end }) => ({ key, kind, start, end }));
  return [
    ...cv.jobs.flatMap((job) => {
      const found = places(job.quotes, job.company);
      const heading = job.roles.flatMap((role) => role.quotes.flatMap((quote) => text.find(quote)));
      const near = found.filter((place) => heading.some((span) => Math.abs(line(span.start) - line(place.start)) <= 3));
      return anchors(job.ref, "job", near.length > 0 ? near : found);
    }),
    ...cv.projects.flatMap((project) => anchors(project.ref, "project", places(project.quotes, project.name))),
  ];
}

/** Texts of links: their addresses are in the list of links. */
const LINK_LABELS = /^(?:(?:linkedin|github|gitlab|website|portfolio|e-?mail)[\s·|,•-]*)+$/i;

/** The lines nothing in the agent's output touches. Headings and the list of links are not facts. */
function uncoveredLines(cv: ExtractedCv, text: CvText): string[] {
  const used: Span[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      const whole = text.find(value);
      used.push(...(whole.length > 0 ? whole : value.split("\n").flatMap((line) => text.find(line.replace(/^\s*[-*]\s+/, "")))));
    } else if (Array.isArray(value)) value.forEach(visit);
  };
  const collect = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (["quotes", "duties", "description", "context"].includes(key)) visit(child);
      else collect(child);
    }
  };
  collect(cv);
  visit(cv.unmapped.map((item) => item.text));
  const covered = new Set(text.linesOf(used));
  const links = text.lines.findIndex((line) => line.raw === "Links in the file:");
  return text.lines
    .filter((line, i) => !covered.has(i) && (links < 0 || i < links) && /[\p{L}\p{N}]/u.test(line.raw) && !isHeading(normalizeText(line.raw)) && !LINK_LABELS.test(line.raw))
    .map((line) => line.raw);
}

const hasFacts = (block: object): boolean => Object.values(block).some((fact) => fact !== null);

/** The contract has no empty lists: an empty list is null. */
function nonEmpty<T>(items: T[]): T[] | null {
  return items.length > 0 ? items : null;
}
