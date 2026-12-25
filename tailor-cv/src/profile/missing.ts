// The facts the writing rules need and the profile does not have: the **Missing** field of each block of
// `profile-data.md`, and the questions of the match. Code finds them, the agent asks them in the one confirmation.
import type { CandidateProfile, GroupMatch, GroupRequirements, Period, ProfileQuestion, RequirementKind } from "../contract/index.ts";
import type { ComputedFacts } from "./computed.ts";
import { slugify } from "./ids.ts";

/** A question to ask. The first keys are those of its record in `confirmation.json`. */
export interface MissingFact extends Pick<ProfileQuestion, "id" | "unit" | "field" | "requirement_id" | "period" | "question"> {
  /** The block of `profile-data.md`, or "match" for a question of the match. */
  block: string;
  /** The rules that need it. */
  rules: string[];
  /** What the agent does with it first: propose a value, or look whether the text already says it. null: just ask. */
  hint: string | null;
}

export interface MissingFacts {
  facts: MissingFact[];
  /** Achievements the match uses that lack something but are not asked about now. */
  achievements_not_asked: number;
}

/** Achievements to ask about in one conversation: those that the most requirements rest on. */
const ACHIEVEMENTS_TO_ASK = 5;

/** The block of the profile an answer about a requirement goes to. */
const BLOCK_OF: Partial<Record<RequirementKind, string>> = {
  skill: "skills",
  language: "languages",
  education: "education",
  certification: "education",
};

/** The start of a long text: enough to know which achievement is meant. */
const shorten = (text: string): string => (text.length > 80 ? `${text.slice(0, 80).replace(/\s+\S*$/, "")}…` : text);

/** `asked`: the questions this group has a record of; they are not found again. */
export function missingFacts(
  profile: CandidateProfile,
  { requirements, match, computed, asked }: {
    requirements: GroupRequirements;
    match: GroupMatch;
    computed: ComputedFacts;
    asked: ProfileQuestion[];
  },
): MissingFacts {
  const facts: MissingFact[] = [];
  const known = (unit: string | null, field: string, period: Period | null, requirement: string | null): boolean =>
    asked.some(
      (entry) =>
        entry.unit === unit &&
        entry.field === field &&
        entry.requirement_id === requirement &&
        entry.period?.start === period?.start &&
        entry.period?.end === period?.end,
    );
  const ask = (
    block: string,
    rules: string[],
    unit: string | null,
    field: string,
    question: string,
    { hint = null, period = null, requirement = null, key = "" }: { hint?: string | null; period?: Period | null; requirement?: string | null; key?: string } = {},
  ): void => {
    if (known(unit, field, period, requirement)) return;
    const id = `pq-${slugify([unit ?? "new", field, key].join(" "), 20)}`;
    facts.push({ id, unit, field, requirement_id: requirement, period, question, block, rules, hint });
  };
  const { person, search, contacts } = profile;
  const newest = profile.jobs?.find(({ id }) => id === computed.jobs_newest_first?.[0]);
  const fromJob = newest ? `Propose it from the most recent job: ${newest.roles[0]?.title} at ${newest.company}.` : null;

  if (!person.name) ask("P-01", ["GEN-05"], "person", "name", "What name should the CV show?");
  if (!person.title) ask("P-01", ["HEADER-03"], "person", "title", "What is your current or last job title?", { hint: fromJob });
  if (!person.level) ask("P-01", ["HEADER-03"], "person", "level", "What level do you have in your current or last job?", { hint: fromJob });

  if (!search.target_roles) ask("P-02", ["SUM-01"], "search", "target_roles", "Which roles are you looking for?");
  if (!search.apply_locations) ask("P-02", ["HEADER-01", "GEN-09"], "search", "apply_locations", "In which countries or cities do you apply?");
  if (!search.region) ask("P-02", ["GEN-09"], "search", "region", "In which region do you look for work, for example the EU?", { hint: "Propose it when the places say it." });
  if (!search.work_formats) ask("P-02", ["HEADER-01"], "search", "work_formats", "Do you look for on-site, hybrid or remote work?");
  if (!search.current_city) ask("P-02", ["HEADER-01"], "search", "current_city", "In which city do you live now?");
  if (!search.time_zone) ask("P-02", ["HEADER-01"], "search", "time_zone", "What is your time zone?", { hint: "Propose it from the city." });

  if (!contacts.phone) ask("P-03", ["HEADER-02"], "contacts", "phone", "What phone number should the CV show?");
  if (!contacts.email) ask("P-03", ["HEADER-02"], "contacts", "email", "What email should the CV show?");
  if (!contacts.linkedin) ask("P-03", ["HEADER-02"], "contacts", "linkedin", "Do you have a LinkedIn profile?");
  if (!contacts.github && requirements.technical_role) ask("P-03", ["HEADER-02"], "contacts", "github", "Do you have a GitHub profile?");

  // P-04: a skill the match rests on, with nothing behind it.
  const uses = new Map<string, number>();
  for (const { units } of match.matches) for (const ref of units ?? []) uses.set(ref, (uses.get(ref) ?? 0) + 1);
  for (const { id, name, evidence } of profile.skills ?? []) {
    // The match may ask the same in better words.
    const byRequirement = match.matches.some(({ units, question }) => question && units?.includes(id));
    if (uses.has(id) && !evidence && !byRequirement) ask("P-04", ["GEN-12", "SKILL-01"], id, "evidence", `Where did you use ${name}?`);
  }

  // P-05: the achievements the CV will rest on.
  const lacking = (profile.achievements ?? [])
    .filter(({ id }) => uses.has(id))
    .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0))
    .map((entry) => {
      const text = [entry.result, entry.measure, entry.how].join(" ");
      const about = `"${shorten(entry.result)}"`;
      const says = "Look at the text of the achievement and its project first: ask only when it does not say it.";
      const found: Parameters<typeof ask>[] = [];
      const add = (rules: string[], field: string, question: string, hint: string | null): void =>
        void found.push(["P-05", rules, entry.id, field, question, { hint }]);
      if (!entry.number && !/\d/.test(text)) {
        add(["EXP-02", "EXP-04"], "number", `Is there a number for ${about}?`, "Suggest which kind of number it could be (time, money, volume, errors, users), never a value.");
      } else if (!entry.number_context) {
        add(["EXP-04"], "number_context", `What is the number in ${about} compared with, and at what scale?`, says);
      }
      if (!entry.contribution) add(["GEN-03"], "contribution", `Is ${about} your own result or a team's? What was your part?`, says);
      else if (entry.contribution === "team" && !entry.own_part) add(["GEN-03"], "own_part", `What was your own part in ${about}?`, says);
      if (!entry.how) add(["EXP-06"], "how", `How did you achieve ${about}?`, `${says} When a duty of the job or the context names a likely way, propose it: a link between the two is used only after the candidate confirms it.`);
      return found.filter(([, , unit, field]) => !known(unit, field, null, null));
    })
    .filter((found) => found.length > 0);
  for (const found of lacking.slice(0, ACHIEVEMENTS_TO_ASK)) for (const call of found) ask(...call);

  if (!profile.jobs) ask("P-06", ["EXP-01"], null, "jobs", "Which jobs have you had: company, title, dates?");
  for (const job of profile.jobs ?? []) {
    const propose = "Propose it from what you know about the company, marked as a proposal.";
    if (!job.industry && requirements.industries) ask("P-06", ["SUM-02"], job.id, "industry", `What industry is ${job.company} in?`, { hint: propose });
    if (!job.market_types && requirements.market_types) ask("P-06", ["SUM-02"], job.id, "market_types", `Does ${job.company} sell to businesses (B2B), to consumers (B2C) or both?`, { hint: propose });
    if (job.roles.every(({ description, duties }) => !description && !duties) && job.projects.every(({ context }) => !context)) {
      ask("P-06", ["EXP-03"], job.id, "roles", `What was your role at ${job.company}?`);
    }
  }

  for (const { period, filled_by } of computed.gaps ?? []) {
    if (filled_by) continue;
    ask("P-07", ["GAP-01"], null, "projects", `Did you work on a project of your own, open source, study or freelance between ${period.start} and ${period.end}?`, {
      period,
      key: `${period.start} ${period.end}`,
      hint: "Never ask the reason for the gap.",
    });
  }

  const has = (name: string): boolean => (profile.languages ?? []).some((language) => language.name.toLowerCase() === name.toLowerCase());
  // Requirements the questions below already ask about.
  const askedHere = new Set<string>();
  for (const { name } of requirements.languages ?? []) {
    if (has(name)) continue;
    const requirement = requirements.requirements.find(({ kind, text }) => kind === "language" && text.toLowerCase().includes(name.toLowerCase()))?.id ?? null;
    if (requirement) askedHere.add(requirement);
    ask("P-08", ["SKILL-03"], null, "languages", `What is your level of ${name}?`, { requirement, key: name });
  }

  if (!profile.education.qualifications) {
    const requirement = requirements.requirements.find(({ kind }) => kind === "education")?.id ?? null;
    if (requirement) askedHere.add(requirement);
    ask("P-09", ["EDU-01"], null, "education", "What is your highest degree or qualification: title, institution, year?", { requirement });
  }

  for (const { requirement_id, question } of match.matches) {
    const requirement = requirements.requirements.find(({ id }) => id === requirement_id);
    if (!question || !requirement || askedHere.has(requirement_id)) continue;
    ask("match", ["GEN-03"], null, BLOCK_OF[requirement.kind] ?? "achievements", question, { requirement: requirement_id, key: requirement_id.replace(/^mreq-/, "") });
  }
  return { facts, achievements_not_asked: Math.max(0, lacking.length - ACHIEVEMENTS_TO_ASK) };
}
