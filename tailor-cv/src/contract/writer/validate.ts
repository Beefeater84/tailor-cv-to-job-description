// Validators of the writer's files. Each checks the schema first and, only when it passes, the references.
// Without the related files a validator checks what the file says about itself; with them, the links to them too.
// Each throws ContractError listing every violation of the failed step.
import { isDeepStrictEqual } from "node:util";
import type { SchemaObject } from "ajv";
import analysisSchema from "../../../contract/analysis.schema.json" with { type: "json" };
import confirmationSchema from "../../../contract/confirmation.schema.json" with { type: "json" };
import cvSchema from "../../../contract/cv.schema.json" with { type: "json" };
import groupSchema from "../../../contract/group.schema.json" with { type: "json" };
import matchSchema from "../../../contract/match.schema.json" with { type: "json" };
import reportSchema from "../../../contract/report.schema.json" with { type: "json" };
import requirementsSchema from "../../../contract/requirements.schema.json" with { type: "json" };
import { ContractError } from "../error.ts";
import { compileSchema, consumerSchema } from "../schema.ts";
import type { CandidateProfile, Period } from "../types.ts";
import { profileUnits } from "../units.ts";
import type { ProfileUnit } from "../units.ts";
import { checkMembers, mergeAnalyses, mergedPriority } from "./merge.ts";
import { hasQuote, hasTerm, vacancyTexts } from "./text.ts";
import type {
  CvLine,
  CvReport,
  GroupConfirmation,
  GroupMatch,
  GroupRequirements,
  TailoredCv,
  Vacancy,
  VacancyAnalysis,
  VacancyGroup,
} from "./types.ts";

/** The JSON Schemas of the writer's files, as stored in `contract/`. */
export const WRITER_SCHEMAS = {
  analysis: analysisSchema,
  group: groupSchema,
  requirements: requirementsSchema,
  match: matchSchema,
  confirmation: confirmationSchema,
  cv: cvSchema,
  report: reportSchema,
};

/** Checks as the producer: this version, no unknown keys. `consumer` accepts any 1.x and ignores unknown keys (ADR 8). */
interface Validator<T, R> {
  (value: unknown, related?: R): T;
  consumer(value: unknown): T;
}

function validator<T, R>(
  name: string,
  schema: SchemaObject,
  references: (value: T, related: R | undefined) => string[],
): Validator<T, R> {
  const strict = compileSchema(schema);
  const relaxed = schema.$id ? compileSchema(consumerSchema(schema)) : strict;
  const check = (broken: string[], value: unknown, related?: R): T => {
    if (broken.length > 0) throw new ContractError(name, broken);
    const violations = references(value as T, related);
    if (violations.length > 0) throw new ContractError(name, violations);
    return value as T;
  };
  return Object.assign((value: unknown, related?: R) => check(strict(value), value, related), {
    consumer: (value: unknown) => check(relaxed(value), value),
  });
}

/** Violations for values that occur twice. `at` gives the path of the i-th value. */
function duplicates(values: string[], at: (index: number) => string): string[] {
  return values.flatMap((value, i) => (values.indexOf(value) < i ? [`${at(i)}: duplicate "${value}"`] : []));
}

/** A bound of a period as a month, so that "2018" and "2018-04" compare: a year starts in January and ends in December. */
function bound(date: string, edge: "start" | "end"): string {
  if (date === "present") return "9999-12";
  return date.length === 4 ? `${date}-${edge === "start" ? "01" : "12"}` : date;
}

function inOrder({ start, end }: Period): boolean {
  return bound(start, "start") <= bound(end, "end");
}

const NULLABLE_TEXT = { type: ["string", "null"], minLength: 1 };

/**
 * Checks a `vacancy.json` as its consumer (ADR 8): the major version and the keys the writer uses.
 * Keys of a newer minor version are allowed and kept.
 */
export const validateVacancy = validator<Vacancy, never>(
  "Vacancy",
  {
    type: "object",
    properties: {
      schema_version: { type: "string", pattern: "^1\\.[0-9]+$" },
      source_url: { type: "string", format: "uri", pattern: "^https?://" },
      site: { type: "string", minLength: 1 },
      extracted_by: { enum: ["rule", "llm", "api"] },
      fetched_at: { type: "string", format: "date-time" },
      title: NULLABLE_TEXT,
      company: NULLABLE_TEXT,
      hiring_manager: NULLABLE_TEXT,
      company_description: NULLABLE_TEXT,
      tags: { type: ["array", "null"], minItems: 1, items: { type: "string" } },
      description: { type: "string", pattern: "\\S" },
    },
    required: [
      "schema_version",
      "source_url",
      "site",
      "extracted_by",
      "fetched_at",
      "title",
      "company",
      "hiring_manager",
      "company_description",
      "tags",
      "description",
    ],
  },
  ({ schema_version, extracted_by }) =>
    extracted_by === "api" && Number(schema_version.split(".")[1]) < 1
      ? [`/extracted_by: "api" needs schema_version 1.1 or later, this is ${schema_version}`]
      : [],
);

/** Checks `analysis.json`; with the vacancy, also that every quote and keyword is in it. */
export const validateAnalysis = validator<VacancyAnalysis, { vacancy: Vacancy }>(
  "Vacancy analysis",
  analysisSchema,
  (analysis, related) => {
    const requirements = analysis.requirements.map(({ id }) => id);
    const responsibilities = (analysis.responsibilities ?? []).map(({ id }) => id);
    const problems = analysis.problems ?? [];
    const violations = [
      ...duplicates(requirements, (i) => `/requirements/${i}/id`),
      ...duplicates(responsibilities, (i) => `/responsibilities/${i}/id`),
      ...duplicates(problems.map(({ id }) => id), (i) => `/problems/${i}/id`),
      ...duplicates((analysis.review ?? []).map(({ item }) => item), (i) => `/review/${i}/item`),
    ];
    analysis.keywords.forEach((keyword, i) =>
      keyword.requirements?.forEach((id, j) => {
        if (!requirements.includes(id)) violations.push(`/keywords/${i}/requirements/${j}: unknown requirement "${id}"`);
      }),
    );
    analysis.areas_of_work?.forEach((area, i) =>
      area.based_on.forEach((id, j) => {
        if (!requirements.includes(id) && !responsibilities.includes(id)) {
          violations.push(`/areas_of_work/${i}/based_on/${j}: unknown requirement or responsibility "${id}"`);
        }
      }),
    );
    problems.forEach(({ origin }, i) => {
      if (origin.kind === "vacancy") violations.push(`/problems/${i}/origin/kind: a problem is a proposal, not a fact of the vacancy`);
    });
    if (!related) return violations;

    const { vacancy } = related;
    const texts = vacancyTexts(vacancy);
    const inDescription = (quote: string, at: string): void => {
      if (!hasQuote(vacancy.description, quote)) violations.push(`${at}: the quote is not in the description of the vacancy: "${quote}"`);
    };
    const inVacancy = (quote: string | null | undefined, at: string): void => {
      if (typeof quote !== "string" || texts.some((text) => hasQuote(text, quote))) return;
      violations.push(`${at}: the quote is not in the vacancy: "${quote}"`);
    };
    analysis.requirements.forEach(({ quote }, i) => inDescription(quote, `/requirements/${i}/quote`));
    analysis.responsibilities?.forEach(({ quote }, i) => inDescription(quote, `/responsibilities/${i}/quote`));
    analysis.languages?.forEach(({ quote }, i) => inVacancy(quote, `/languages/${i}/quote`));
    problems.forEach(({ origin }, i) => inVacancy(origin.quote, `/problems/${i}/origin/quote`));
    for (const key of ["title", "company", "seniority", "company_context", "industry", "market_types"] as const) {
      inVacancy(analysis[key]?.origin.quote, `/${key}/origin/quote`);
    }
    analysis.keywords.forEach(({ term }, i) => {
      if (!texts.some((text) => hasTerm(text, term))) violations.push(`/keywords/${i}/term: the vacancy does not have "${term}"`);
    });
    return violations;
  },
);

/** Checks `group.json`. */
export const validateGroup = validator<VacancyGroup, never>("Vacancy group", groupSchema, () => []);

/** Checks `requirements.json`; with the analyses of the group, also the members and everything code derives. */
export const validateRequirements = validator<GroupRequirements, { analyses: VacancyAnalysis[] }>(
  "Merged requirements",
  requirementsSchema,
  (file, related) => {
    const ids = file.requirements.map(({ id }) => id);
    const violations = [
      ...duplicates(ids, (i) => `/requirements/${i}/id`),
      ...duplicates((file.problems ?? []).map(({ id }) => id), (i) => `/problems/${i}/id`),
    ];
    file.requirements.forEach((r, i) => {
      const count = new Set(r.members.map((m) => m.vacancy_id)).size;
      if (r.vacancy_count !== count) violations.push(`/requirements/${i}/vacancy_count: is ${r.vacancy_count}, its members give ${count}`);
      if (r.must_have_count > r.vacancy_count) violations.push(`/requirements/${i}/must_have_count: is more than vacancy_count`);
      if (r.priority !== mergedPriority(r.vacancy_count, r.must_have_count)) {
        violations.push(`/requirements/${i}/priority: does not follow from the counts`);
      }
    });
    file.keywords.forEach(({ requirement_ids }, i) =>
      requirement_ids?.forEach((id, j) => {
        if (!ids.includes(id)) violations.push(`/keywords/${i}/requirement_ids/${j}: unknown merged requirement "${id}"`);
      }),
    );
    if (!related) return violations;

    const broken = checkMembers(file, related.analyses);
    if (broken.length > 0) return [...violations, ...broken];
    const derived = mergeAnalyses(file, related.analyses);
    for (const [key, value] of Object.entries(derived)) {
      if (!isDeepStrictEqual(file[key as keyof typeof derived], value)) {
        violations.push(`/${key}: is not what the analyses of the group give`);
      }
    }
    return violations;
  },
);

/** The files `match.json` and `cv.json` refer to. */
export interface MatchRelated {
  requirements: GroupRequirements;
  profile: CandidateProfile;
}

/** Checks `match.json`; with the related files, that every merged requirement is matched once and every unit exists. */
export const validateMatch = validator<GroupMatch, MatchRelated>("Match", matchSchema, (file, related) => {
  const matched = file.matches.map(({ requirement_id }) => requirement_id);
  const violations = duplicates(matched, (i) => `/matches/${i}/requirement_id`);
  if (!related) return violations;

  const ids = related.requirements.requirements.map(({ id }) => id);
  const refs = new Set(profileUnits(related.profile).map(({ ref }) => ref));
  file.matches.forEach(({ requirement_id, units }, i) => {
    if (!ids.includes(requirement_id)) violations.push(`/matches/${i}/requirement_id: unknown merged requirement "${requirement_id}"`);
    units?.forEach((ref, j) => {
      if (!refs.has(ref)) violations.push(`/matches/${i}/units/${j}: unknown profile unit "${ref}"`);
    });
  });
  for (const id of ids) if (!matched.includes(id)) violations.push(`/matches: "${id}" has no match`);
  return violations;
});

/** Checks `confirmation.json`. */
export const validateConfirmation = validator<GroupConfirmation, never>("Group confirmation", confirmationSchema, (file) => [
  ...duplicates((file.items ?? []).map(({ item }) => item), (i) => `/items/${i}/item`),
  ...duplicates((file.profile_questions ?? []).map(({ id }) => id), (i) => `/profile_questions/${i}/id`),
  ...(file.profile_questions ?? []).flatMap(({ period }, i) => (period && !inOrder(period) ? [`/profile_questions/${i}/period: ends before it starts`] : [])),
  ...(file.items ?? []).flatMap(({ item, decision }, i) =>
    item === "target_title" && decision === "skipped" ? [`/items/${i}/decision: the target title cannot be skipped`] : [],
  ),
]);

/** Violations for facts of the CV that must equal the profile. */
function checkCopiedFacts(cv: TailoredCv, profile: CandidateProfile): string[] {
  const violations: string[] = [];
  // A value the CV leaves out (null) is fine, a different one is not.
  const same = (value: unknown, fact: unknown, at: string): void => {
    if (value !== null && !isDeepStrictEqual(value, fact)) {
      violations.push(`${at}: ${JSON.stringify(value)} is not the value of the profile, ${JSON.stringify(fact ?? null)}`);
    }
  };
  // The dates of a single line are those of the jobs, projects and notes it names.
  const jobOf = new Map((profile.jobs ?? []).flatMap((job) => job.projects.map(({ id }) => [id, job.id] as const)));
  const periodsOf = new Map<string, Period[]>([
    ...(profile.jobs ?? []).map((job) => [job.id, job.roles.map(({ period }) => period)] as const),
    ...[...(profile.jobs ?? []).flatMap((job) => job.projects), ...(profile.projects ?? []), ...(profile.period_notes ?? [])].map(
      ({ id, period }) => [id, period ? [period] : []] as const,
    ),
  ]);
  cv.experience?.forEach((entry, i) => {
    if (entry.type !== "line" || !entry.period) return;
    // The dates of a named job win over those of its projects, which may be only years.
    const dated = entry.units.filter((ref) => !entry.units.includes(jobOf.get(ref) ?? "") && periodsOf.get(ref)?.length);
    const periods = dated.flatMap((ref) => periodsOf.get(ref) ?? []);
    const [first, ...others] = periods;
    if (!first) {
      violations.push(`/experience/${i}/period: the line names no job, project or note with dates`);
      return;
    }
    const { start, end } = others.reduce(
      (span, period) => ({
        start: bound(period.start, "start") < bound(span.start, "start") ? period.start : span.start,
        end: bound(period.end, "end") > bound(span.end, "end") ? period.end : span.end,
      }),
      first,
    );
    // A line about one job may show some of its roles: an earlier one, when the job itself is printed with the later ones.
    const isRole = dated.length === 1 && periods.some((p) => p.start === entry.period?.start) && periods.some((p) => p.end === entry.period?.end);
    if (!isRole && (entry.period.start !== start || entry.period.end !== end)) {
      const roles = dated.length === 1 && periods.length > 1 ? `, or the dates of its roles: ${periods.map((p) => `${p.start} to ${p.end}`).join(", ")}` : "";
      violations.push(`/experience/${i}/period: the units of the line give ${start} to ${end}${roles}`);
    }
  });
  same(cv.header.name, profile.person.name, "/header/name");
  for (const key of ["phone", "email", "linkedin", "github"] as const) {
    same(cv.header.contacts[key], profile.contacts[key], `/header/contacts/${key}`);
  }
  cv.experience?.forEach((entry, i) => {
    if (entry.type !== "job") return;
    const job = profile.jobs?.find(({ id }) => id === entry.job_id);
    if (!job) {
      violations.push(`/experience/${i}/job_id: unknown job "${entry.job_id}"`);
      return;
    }
    same(entry.company, job.company, `/experience/${i}/company`);
    entry.positions.forEach(({ title, period }, j) => {
      if (!job.roles.some((role) => role.title === title && isDeepStrictEqual(role.period, period))) {
        violations.push(`/experience/${i}/positions/${j}: "${title}" with this period is not a role of "${job.id}"`);
      }
    });
  });
  cv.projects?.forEach((entry, i) => {
    const project = profile.projects?.find(({ id }) => id === entry.project_id);
    if (!project) {
      violations.push(`/projects/${i}/project_id: unknown project outside jobs "${entry.project_id}"`);
      return;
    }
    same(entry.name, project.name, `/projects/${i}/name`);
    same(entry.period, project.period, `/projects/${i}/period`);
    same(entry.link, project.link, `/projects/${i}/link`);
  });
  cv.education?.forEach((entry, i) => {
    const at = `/education/${i}`;
    const [, list, index] = entry.unit.split("/");
    if (list === "qualifications") {
      const unit = profile.education.qualifications?.[Number(index)];
      if (!unit) return;
      same(entry.title, unit.title, `${at}/title`);
      same(entry.institution, unit.institution, `${at}/institution`);
      same(entry.year, unit.year, `${at}/year`);
    } else if (list === "certifications") {
      const unit = profile.education.certifications?.[Number(index)];
      if (!unit) return;
      same(entry.title, unit.name, `${at}/title`);
      same(entry.institution, unit.issuer, `${at}/institution`);
      same(entry.year, unit.year, `${at}/year`);
    } else {
      violations.push(`${at}/unit: "${entry.unit}" is not a qualification or a certification`);
    }
  });
  return violations;
}

/** Every text of the CV with its references and its path. `owner` is the job or project the text stands under. */
function cvTexts(cv: TailoredCv): { units: string[]; requirements: string[] | null; at: string; owner: string | null }[] {
  const found: { units: string[]; requirements: string[] | null; at: string; owner: string | null }[] = [];
  const add = (line: Pick<CvLine, "units"> & Partial<CvLine>, at: string, owner: string | null = null): void => {
    found.push({ units: line.units, requirements: line.requirements ?? null, at, owner });
  };
  add(cv.header.title, "/header/title");
  add(cv.header.location, "/header/location");
  for (const key of ["summary", "competencies", "skills", "hobbies"] as const) {
    cv[key]?.forEach((line, i) => add(line, `/${key}/${i}`));
  }
  cv.experience?.forEach((entry, i) => {
    if (entry.type === "line") {
      add(entry, `/experience/${i}`);
      return;
    }
    if (entry.intro) add(entry.intro, `/experience/${i}/intro`, entry.job_id);
    entry.bullets?.forEach((line, j) => add(line, `/experience/${i}/bullets/${j}`, entry.job_id));
  });
  cv.projects?.forEach((entry, i) => {
    add(entry.intro, `/projects/${i}/intro`, entry.project_id);
    entry.bullets?.forEach((line, j) => add(line, `/projects/${i}/bullets/${j}`, entry.project_id));
  });
  return found;
}

/**
 * Checks `cv.json`; with the related files, also that every unit and merged requirement exists, that the texts of a
 * job or a project name something of it and nothing of another one, and that copied facts equal the profile.
 */
export const validateCv = validator<TailoredCv, MatchRelated>("Tailored CV", cvSchema, (cv, related) => {
  const jobs = (cv.experience ?? []).map((entry, i) => ({ entry, i })).filter(({ entry }) => entry.type === "job");
  const violations = [
    ...duplicates(cv.sources.map(({ vacancy_id }) => vacancy_id), (i) => `/sources/${i}/vacancy_id`),
    ...duplicates(
      jobs.map(({ entry }) => (entry.type === "job" ? entry.job_id : "")),
      (n) => `/experience/${jobs[n]?.i}/job_id`,
    ),
    ...duplicates((cv.projects ?? []).map(({ project_id }) => project_id), (i) => `/projects/${i}/project_id`),
    ...duplicates((cv.education ?? []).map(({ unit }) => unit), (i) => `/education/${i}/unit`),
  ];
  cv.experience?.forEach((entry, i) => {
    if (entry.type === "line" && entry.period && !inOrder(entry.period)) violations.push(`/experience/${i}/period: ends before it starts`);
  });
  if (!related) return violations;

  const units = new Map<string, ProfileUnit>(profileUnits(related.profile).map((unit) => [unit.ref, unit]));
  const requirementIds = new Set(related.requirements.requirements.map(({ id }) => id));
  for (const { units: refs, requirements, at, owner } of cvTexts(cv)) {
    refs.forEach((ref, i) => {
      const unit = units.get(ref);
      if (!unit) violations.push(`${at}/units/${i}: unknown profile unit "${ref}"`);
      else if (owner !== null && unit.owner !== null && unit.owner !== owner) {
        violations.push(`${at}/units/${i}: "${ref}" belongs to "${unit.owner}", not to "${owner}"`);
      } else if (owner !== null && unit.evidence_owners && !unit.evidence_owners.includes(owner)) {
        violations.push(`${at}/units/${i}: the evidence of "${ref}" is not in "${owner}"`);
      }
    });
    if (owner !== null && !refs.some((ref) => units.get(ref)?.owner === owner)) {
      violations.push(`${at}/units: names nothing of "${owner}": the job, a project or an achievement`);
    }
    requirements?.forEach((id, i) => {
      if (!requirementIds.has(id)) violations.push(`${at}/requirements/${i}: unknown merged requirement "${id}"`);
    });
  }
  cv.education?.forEach(({ unit }, i) => {
    if (!units.has(unit)) violations.push(`/education/${i}/unit: unknown profile unit "${unit}"`);
  });
  return [...violations, ...checkCopiedFacts(cv, related.profile)];
});

/** Checks `report.json`. */
export const validateReport = validator<CvReport, never>("CV report", reportSchema, (file) =>
  duplicates(file.rules.map(({ rule }) => rule), (i) => `/rules/${i}/rule`),
);
