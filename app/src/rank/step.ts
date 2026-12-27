// The connected agent reads the best found vacancies of a group (ADR 34): this writes the work folder for a batch, checks
// the answer and saves it. The code calls no model.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RESULT_FILE, acceptStep, prepareStep, StepRejectedError } from "../../../tailor-cv/src/agent-step/index.ts";
import type { AgentRun, AgentStep, StepInput } from "../../../tailor-cv/src/agent-step/index.ts";
import { SEARCH_SCHEMAS } from "../../../vacancy-search/src/contract/index.ts";
import type { Assessment, FitBand, FoundVacancy } from "../../../vacancy-search/src/contract/index.ts";
import { changesSince, rankGroup, vacancyHash } from "../../../vacancy-search/src/rank/index.ts";
import type { AssessmentChanges, RankedGroupVacancy } from "../../../vacancy-search/src/rank/index.ts";
import { getFound, openGroup } from "../../../vacancy-search/src/run/index.ts";
import { getAssessment, getFoundVacancy, saveAssessments } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { briefHash, readCandidate } from "./candidate.ts";
import type { CandidateBrief } from "./candidate.ts";
import { checkJudgements } from "./check.ts";
import type { Judgement } from "./check.ts";
import { dropBatch, keepBatch, openBatch } from "./open.ts";
import type { BeingRead } from "./open.ts";

export const DEFAULT_TOTAL = 20;
export const DEFAULT_BATCH = 10;

const CANDIDATE_FILE = "candidate.json";

/** What is asked for. After a batch the rest of it is the next one. */
export interface Wanted {
  /** Found vacancies to read, over all batches. */
  total: number;
  batch: number;
  /** Also the ones the quick fit calls poor. */
  poor: boolean;
  /** Only these, whatever their band and mark; null for the best ones. */
  ids: string[] | null;
}

interface Meta {
  group_id: string;
  /** The search data belongs to the group with this date, not to a later one with the same id. */
  group_created_at: string;
  /** `name` is the file without ".md". `quotable`: the title and the places; the text is in the file. */
  vacancies: { name: string; id: string; sha256: string; quotable: string[] }[];
  rest: Wanted | null;
}

interface Answer {
  meta: Meta;
  judgements: Judgement[];
  candidateSha256: string;
  agent: AgentRun;
}

const { properties, definitions } = SEARCH_SCHEMAS.assessment;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    assessments: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          vacancy: { type: "string", pattern: "^vacancy-[0-9]+$", description: "The file name without .md." },
          fit: properties.fit,
          reason: { type: "string", pattern: "\\S", maxLength: 200, description: properties.reason.description },
          covered: { ...properties.covered, maxItems: 6 },
          missing: { ...properties.missing, maxItems: 6 },
          restrictions: { ...properties.restrictions, maxItems: 5 },
        },
        required: ["vacancy", "fit", "reason", "covered", "missing", "restrictions"],
        additionalProperties: false,
      },
    },
  },
  required: ["assessments"],
  additionalProperties: false,
  definitions,
};

/** Between the facts and the text. The facts have one line each, so the first one is ours. */
const RULE = "\n---\n";

const STEP: AgentStep<Meta, { assessments: Judgement[] }, Answer> = {
  name: "vacancy-assessment",
  version: "1.3.0",
  instructions: readFileSync(new URL("./prompt.md", import.meta.url), "utf8").replace(/\r\n/g, "\n"),
  outputSchema: OUTPUT_SCHEMA,
  verify({ assessments }, { meta, inputs, agent }) {
    const brief = JSON.parse(inputs[CANDIDATE_FILE]!) as CandidateBrief;
    const given = meta.vacancies.map(({ name, quotable }) => {
      const file = inputs[`${name}.md`]!;
      return { vacancy: name, quotable: [...quotable, file.slice(file.indexOf(RULE) + RULE.length)] };
    });
    const violations = checkJudgements(assessments, given, brief);
    if (violations.length > 0) throw new StepRejectedError(violations);
    return { meta, judgements: assessments, candidateSha256: briefHash(brief), agent };
  },
};

const line = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Only what `vacancyHash` covers, so that a change of anything the model has read makes its answer outdated. */
function vacancyFile({ title, company, language, work_format, years_of_experience: years, description }: FoundVacancy, places: string[], today: string): string {
  const facts = [
    ["Title", title],
    ["Company", company.name],
    ["Places", places.join("; ") || null],
    ["Work format", work_format],
    ["Years of experience", years && (years.min === null ? `up to ${years.max}` : years.max === null ? `from ${years.min}` : `${years.min} to ${years.max}`)],
    ["Language of the text", language],
    ["Today", today],
  ];
  return `${facts.flatMap(([name, value]) => (value ? [`${name}: ${line(value)}`] : [])).join("\n")}${RULE}${description.trim()}\n`;
}

/** A vacancy to read: not read yet, or read before something changed. */
const isToRead = ({ assessment, outdated }: RankedGroupVacancy): boolean => assessment === null || outdated !== null;

/**
 * What a batch is made of, the best by the quick fit first. `ranked`: in the order of `rankGroup`. `poorLeftOut`: new ones
 * that are not read because the quick fit calls them poor.
 */
export function openToRead(ranked: RankedGroupVacancy[], { ids, poor }: Pick<Wanted, "ids" | "poor">): { readable: RankedGroupVacancy[]; poorLeftOut: number } {
  const isWanted = ({ found_vacancy_id, mark }: RankedGroupVacancy): boolean => (ids ? ids.includes(found_vacancy_id) : mark === "new");
  const open = ranked.filter((entry) => isWanted(entry) && isToRead(entry));
  const readable = ids || poor ? open : open.filter(({ fit }) => fit!.band !== "poor");
  return { readable, poorLeftOut: open.length - readable.length };
}

export interface PreparedBatch {
  /** Null when there is nothing left to read. */
  dir: string | null;
  vacancies: { id: string; title: string; company: string }[];
  /** Characters of all files the model reads. */
  characters: { candidate: number; vacancies: number; prompt: number };
  /** New vacancies that are not read because the quick fit calls them poor. */
  poor_left_out: number;
  /** Batches of other windows, with their vacancies that would have been read here. */
  being_read: BeingRead[];
}

/** Writes the work folder for the next batch: the best vacancies by the quick fit first, without those being read already. */
export async function prepareAssessment(store: Store, root: string, groupId: string, wanted: Wanted, now = new Date()): Promise<PreparedBatch> {
  const group = openGroup(store, root, groupId);
  const candidate = readCandidate(root, now);
  if (!candidate) throw new Error('There is no candidate profile yet, so nothing can be compared with it. Read a CV first: start Claude Code in the project and write "Read my CV my-cv/cv.pdf into the profile."');
  const { vacancies: ranked } = rankGroup(store, root, groupId, candidate);
  const { ids } = wanted;
  const unknown = ids?.filter((id) => !ranked.some(({ found_vacancy_id }) => found_vacancy_id === id)) ?? [];
  if (unknown.length > 0) throw new Error(`The found list of the group "${groupId}" has no ${unknown.map((id) => `"${id}"`).join(", ")}`);

  const { readable, poorLeftOut } = openToRead(ranked, wanted);
  let beingRead: BeingRead[] = [];
  let free: RankedGroupVacancy[] = [];
  let chosen: FoundVacancy[] = [];
  const dir = openBatch(store, root, groupId, now, (open) => {
    const isReadable = (id: string): boolean => readable.some(({ found_vacancy_id }) => found_vacancy_id === id);
    beingRead = open.map((batch) => ({ ...batch, ids: batch.ids.filter(isReadable) })).filter((batch) => batch.ids.length > 0);
    const taken = new Set(beingRead.flatMap((batch) => batch.ids));
    // Another window can have saved its answer since the ranking was made.
    const isSame = ({ found_vacancy_id: id, assessment }: RankedGroupVacancy): boolean => getAssessment(store, groupId, id)?.assessed_at === assessment?.assessed_at;
    free = readable.filter((entry) => !taken.has(entry.found_vacancy_id) && isSame(entry));
    chosen = free.slice(0, Math.min(wanted.total, wanted.batch)).flatMap(({ found_vacancy_id }) => getFoundVacancy(store, found_vacancy_id) ?? []);
    return chosen.map(({ id }) => id);
  });
  if (dir === null) return { dir, vacancies: [], characters: { candidate: 0, vacancies: 0, prompt: 0 }, poor_left_out: poorLeftOut, being_read: beingRead };

  const today = now.toISOString().slice(0, 10);
  const files = chosen.map((vacancy, i) => {
    const places = [...new Set(vacancy.postings.flatMap(({ locations }) => locations?.map(({ text }) => line(text)) ?? []))].filter(Boolean);
    return { name: `vacancy-${i + 1}`, id: vacancy.id, sha256: vacancyHash(vacancy), quotable: [vacancy.title, ...places], content: vacancyFile(vacancy, places, today) };
  });
  const brief = `${JSON.stringify(candidate.brief, null, 1)}\n`;
  const left = wanted.total - chosen.length;
  const leftIds = ids && ids.filter((id) => !chosen.some((vacancy) => vacancy.id === id));
  const meta: Meta = {
    group_id: groupId,
    group_created_at: group.createdAt,
    vacancies: files.map(({ name, id, sha256, quotable }) => ({ name, id, sha256, quotable })),
    rest: left > 0 && free.length > chosen.length ? { ...wanted, total: left, ids: leftIds } : null,
  };
  const inputs: StepInput[] = [
    { file: CANDIDATE_FILE, description: "the candidate.", untrusted: true, content: brief },
    ...files.map(({ name, content }) => ({ file: `${name}.md`, description: "a found vacancy.", untrusted: true, content })),
  ];
  try {
    await prepareStep(STEP, { dir, inputs, meta, preparedAt: now.toISOString() });
  } catch (error) {
    dropBatch(store, root, dir);
    throw error;
  }
  return {
    dir,
    vacancies: chosen.map(({ id, title, company }) => ({ id, title, company: company.name })),
    characters: { candidate: brief.length, vacancies: files.reduce((sum, { content }) => sum + content.length, 0), prompt: STEP.instructions.length },
    poor_left_out: poorLeftOut,
    being_read: beingRead,
  };
}

export interface AcceptedBatch {
  group_id: string;
  /** `outdated`: what has changed since the batch was prepared; the vacancy will be offered again. */
  saved: { id: string; title: string; company: string; fit: FitBand; reason: string; outdated: AssessmentChanges | null }[];
  skipped: { id: string; why: string }[];
  /** What is left of the asked number; null when nothing is. */
  rest: Wanted | null;
}

/** Violations count the answers from 0, and the model knows the vacancies by the names of their files. */
function withNames(dir: string, { violations }: StepRejectedError): StepRejectedError {
  let answers: ({ vacancy?: unknown } | null)[] = [];
  try {
    const result = JSON.parse(readFileSync(join(dir, RESULT_FILE), "utf8").replace(/^\uFEFF/, "")) as { output?: { assessments?: unknown } } | null;
    if (Array.isArray(result?.output?.assessments)) answers = result.output.assessments as typeof answers;
  } catch {
    // Not JSON: the violation says so.
  }
  return new StepRejectedError(
    violations.map((violation) => {
      const name = answers[Number(/^\/output\/assessments\/(\d+)/.exec(violation)?.[1])]?.vacancy;
      return typeof name === "string" ? `${name.slice(0, 40)}: ${violation}` : violation;
    }),
  );
}

/**
 * Checks the answer against the texts it was made from and saves it with their hashes, so one about a vacancy or a profile
 * that has changed since is outdated at once. Throws StepRejectedError with every violation; the batch then stays open for
 * its window. With the answer saved, or when the folder cannot be used any more, it is closed.
 */
export async function acceptAssessment(store: Store, root: string, dir: string, now = new Date()): Promise<AcceptedBatch> {
  const { meta, judgements, candidateSha256, agent } = await acceptStep(STEP, dir).catch((error: unknown) => {
    if (error instanceof StepRejectedError) {
      keepBatch(store, root, dir, now);
      throw withNames(dir, error);
    }
    if (existsSync(join(dir, RESULT_FILE))) dropBatch(store, root, dir);
    throw error;
  });
  const { group_id } = meta;
  if (openGroup(store, root, group_id).createdAt !== meta.group_created_at) throw new Error(`The group "${group_id}" was deleted and made again since the step was prepared: prepare it again`);
  const nowSha256 = readCandidate(root, now)?.sha256 ?? null;
  const saved: AcceptedBatch["saved"] = [];
  const skipped: AcceptedBatch["skipped"] = [];
  const assessments: Assessment[] = [];
  for (const { name, id, sha256 } of meta.vacancies) {
    const { fit, reason, covered, missing, restrictions } = judgements.find(({ vacancy }) => vacancy === name)!;
    const vacancy = getFound(store, root, group_id, id)?.vacancy;
    if (!vacancy) {
      skipped.push({ id, why: "it is no longer in the found list" });
      continue;
    }
    const assessment: Assessment = {
      schema_version: "1.0", found_vacancy_id: id, fit, reason: line(reason), covered, missing, restrictions,
      vacancy_sha256: sha256, candidate_sha256: candidateSha256, assessed_at: now.toISOString(), ...agent,
    };
    const outdated = changesSince(assessment, vacancy, nowSha256);
    const existing = getAssessment(store, group_id, id);
    if (outdated && existing && !changesSince(existing, vacancy, nowSha256)) {
      skipped.push({ id, why: "it has changed since, and a newer answer is there" });
      continue;
    }
    assessments.push(assessment);
    saved.push({ id, title: vacancy.title, company: vacancy.company.name, fit, reason: assessment.reason, outdated });
  }
  saveAssessments(store, group_id, assessments);
  dropBatch(store, root, dir);
  return { group_id, saved, skipped, rest: meta.rest };
}
