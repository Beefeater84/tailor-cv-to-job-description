// The connected agent reads the newest vacancies of a group and proposes filters that find more like them (ADR 34): this
// writes the work folder, checks the answer and stores the proposal. It saves no filters and starts no search.
import { readFileSync } from "node:fs";
import { StepRejectedError, prepareStep } from "../../../tailor-cv/src/agent-step/index.ts";
import type { AgentRun, AgentStep } from "../../../tailor-cv/src/agent-step/index.ts";
import { SEARCH_SCHEMAS } from "../../../vacancy-search/src/contract/index.ts";
import type { FilterProposal, Range } from "../../../vacancy-search/src/contract/index.ts";
import { openGroup } from "../../../vacancy-search/src/run/index.ts";
import { getProposal, saveProposal } from "../../../vacancy-search/src/storage/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { acceptOpen, closeWork, dropBatch, openBatch, openWork, touchedAt } from "../steps/open.ts";
import type { GroupMeta } from "../steps/open.ts";
import { line, textOf, vacancyFile } from "../steps/text.ts";
import { checkProposal } from "./check.ts";
import type { ProposalAnswer } from "./check.ts";
import { exampleHash, newest, readExamples } from "./examples.ts";
import type { Example, ExampleFacts } from "./examples.ts";

interface Meta extends GroupMeta {
  /** `name` is the file without ".md". `places` can be quoted like the title and the text. */
  examples: { name: string; id: string; sha256: string; title: string; places: string[]; facts: ExampleFacts; source_language: string | null }[];
}

interface Answer {
  meta: Meta;
  output: ProposalAnswer;
  agent: AgentRun;
}

const { properties, definitions } = SEARCH_SCHEMAS.filters;

const SENTENCE = { type: "string", pattern: "\\S", maxLength: 200 };
const NAME = { type: "string", pattern: "^example-[0-9]+$", description: "The file name without .md." };
const orNull = (schema: object): object => ({ anyOf: [schema, { type: "null" }] });
const record = (fields: Record<string, object>): object => ({ type: "object", properties: fields, required: Object.keys(fields), additionalProperties: false });
const listOrNull = (item: object, description: string): object => ({ type: ["array", "null"], minItems: 1, maxItems: 40, items: item, description });

const list = (name: "titles_include" | "titles_exclude" | "countries" | "work_formats" | "languages", maxItems: number): object => ({ ...properties[name], type: "array", maxItems });
const proposed = (value: object): object => record({ value, reason: { ...SENTENCE, description: "Why this value." } });
/** A filter that may stay open. */
const open = (value: object): object => record({ value: orNull(value), reason: { ...orNull(SENTENCE), description: "Why this value, or what was seen and why the filter stays open. Null only when value is null and there is nothing to say." } });
const RANGE = { $ref: "#/definitions/range" };

const OUTPUT_SCHEMA = {
  ...record({
    filters: record({
      titles_include: proposed(list("titles_include", 8)),
      titles_exclude: open(list("titles_exclude", 8)),
      countries: open(list("countries", 20)),
      work_formats: open(list("work_formats", 3)),
      company_size: open(RANGE),
      years_of_experience: open(RANGE),
      languages: open(list("languages", 5)),
    }),
    summary: { ...SENTENCE, description: "What the examples have in common." },
    titles_not_met: listOrNull(record({ example: NAME, reason: { ...SENTENCE, description: "Why its title is left out." } }), "Examples whose own title none of the proposed titles finds."),
    read: listOrNull(
      record({
        example: NAME,
        filter: { enum: ["countries", "work_formats", "company_size", "years_of_experience", "languages"], description: "The filter the value is for." },
        quote: { type: "string", pattern: "\\S", maxLength: 400, description: "Word for word from the title, a place or the text of the example. It names the value itself." },
      }),
      "Where the values come from that are not in the facts.",
    ),
  }),
  definitions,
};

const STEP: AgentStep<Meta, ProposalAnswer, Answer> = {
  name: "filter-proposal",
  version: "1.2.0",
  instructions: readFileSync(new URL("./prompt.md", import.meta.url), "utf8").replace(/\r\n/g, "\n"),
  outputSchema: OUTPUT_SCHEMA,
  verify(output, { meta, inputs, agent }) {
    const given = meta.examples.map(({ name, title, places, facts, source_language }) => ({ name, title, places, facts, source_language, quotable: [title, ...places, textOf(inputs[`${name}.md`]!)] }));
    const violations = checkProposal(output, given);
    if (violations.length > 0) throw new StepRejectedError(violations);
    return { meta, output, agent };
  },
};

function rangeText(range: Range | null, unit: string): string | null {
  if (!range) return null;
  const { min, max } = range;
  return `${min === null ? `up to ${max}` : max === null ? `from ${min}` : `${min} to ${max}`} ${unit}`;
}

/** Only what `exampleHash` covers, so that a change of anything the model has read makes its proposal outdated. */
function exampleFile({ title, company, places, seniority, description, facts }: Example): string {
  return vacancyFile(
    [
      ["Title", title],
      ["Company", company],
      ["Places", places.join("; ")],
      ["Countries", facts.countries?.join(", ") ?? null],
      ["Work format", facts.work_format],
      ["Company size", rangeText(facts.company_size, "employees")],
      ["Years of experience", rangeText(facts.years_of_experience, "years")],
      ["Level", seniority],
      ["Language of the text", facts.language],
    ],
    description,
  );
}

export interface PreparedProposal {
  dir: string;
  examples: { id: string; title: string; company: string }[];
  /** Older vacancies of the group that are not read. */
  older_left_out: number;
  /** Vacancies of the group whose file cannot be read. */
  unreadable: string[];
  /** Characters of all files the model reads. */
  characters: number;
}

/** Writes the work folder. A folder of this group that is still open is given up: only the last one is followed. */
export async function prepareProposal(store: Store, root: string, groupId: string, now = new Date()): Promise<PreparedProposal> {
  const group = openGroup(store, root, groupId);
  const { examples: all, unreadable } = readExamples(store, root, groupId);
  const examples = newest(all);
  if (examples.length === 0) throw new Error(`The group "${groupId}" has no vacancy that can be read, so there is nothing to look for more of. Add one to five vacancies to it first, on the page of the group or by their addresses`);
  const files = examples.map((example, i) => ({ name: `example-${i + 1}`, example, content: exampleFile(example) }));
  const meta: Meta = {
    group_id: groupId,
    group_created_at: group.createdAt,
    examples: files.map(({ name, example }) => ({ name, id: example.id, sha256: exampleHash(example), title: line(example.title), places: example.places, facts: example.facts, source_language: example.source_language })),
  };
  let given: string[] = [];
  const dir = openBatch(store, root, "proposal", groupId, now, (open) => {
    given = open.map((batch) => batch.dir);
    return examples.map(({ id }) => id);
  })!;
  for (const old of given) dropBatch(store, root, old);
  try {
    await prepareStep(STEP, { dir, inputs: files.map(({ name, content }) => ({ file: `${name}.md`, description: "an example vacancy.", untrusted: true, content })), meta, preparedAt: now.toISOString() });
  } catch (error) {
    dropBatch(store, root, dir);
    throw error;
  }
  return {
    dir,
    examples: examples.map(({ id, title, company }) => ({ id, title, company })),
    older_left_out: all.length - examples.length,
    unreadable,
    characters: files.reduce((sum, { content }) => sum + content.length, STEP.instructions.length),
  };
}

export interface CurrentProposal {
  proposal: FilterProposal;
  /** The examples are other ones now, or have changed. */
  is_outdated: boolean;
}

function isOutdated({ examples }: FilterProposal, now: Example[]): boolean {
  const hashes = new Map(newest(now).map((example) => [example.id, exampleHash(example)]));
  return hashes.size !== examples.length || examples.some(({ vacancy_id, sha256 }) => hashes.get(vacancy_id) !== sha256);
}

/** The proposal of a group that is neither saved nor discarded yet; null when there is none. */
export function currentProposal(store: Store, root: string, groupId: string, now = readExamples(store, root, groupId).examples): CurrentProposal | null {
  openGroup(store, root, groupId);
  const proposal = getProposal(store, groupId);
  return proposal && { proposal, is_outdated: isOutdated(proposal, now) };
}

export interface AcceptedProposal extends CurrentProposal {
  group_id: string;
  /** False: the examples have changed since, and a proposal from the ones of now is there already. */
  is_saved: boolean;
}

/** Checks the answer and stores it as the proposal of the group. Throws StepRejectedError with every violation; the folder then stays open for its window. */
export async function acceptProposal(store: Store, root: string, dir: string, now = new Date()): Promise<AcceptedProposal> {
  const { meta, output, agent } = await acceptOpen(STEP, store, root, dir, now);
  const { group_id, examples } = meta;
  const { filters, summary, titles_not_met, read } = output;
  const idOf = (name: string): string => examples.find((example) => example.name === name)!.id;
  const names = Object.keys(filters) as (keyof typeof filters)[];
  const each = (part: "value" | "reason"): object => Object.fromEntries(names.map((name) => {
    const value = filters[name][part];
    return [name, typeof value === "string" ? line(value) : value];
  }));
  const proposal: FilterProposal = {
    schema_version: "1.0",
    filters: each("value") as FilterProposal["filters"],
    reasons: each("reason") as FilterProposal["reasons"],
    summary: line(summary),
    examples: examples.map(({ id, sha256 }) => ({ vacancy_id: id, sha256 })),
    titles_not_met: titles_not_met?.map(({ example, reason }) => ({ vacancy_id: idOf(example), reason: line(reason) })) ?? null,
    read: read?.map(({ example, filter, quote }) => ({ vacancy_id: idOf(example), filter, quote })) ?? null,
    proposed_at: now.toISOString(),
    ...agent,
  };
  const current = readExamples(store, root, group_id).examples;
  const is_outdated = isOutdated(proposal, current);
  const known = is_outdated ? currentProposal(store, root, group_id, current) : null;
  const is_saved = !known || known.is_outdated;
  if (is_saved) saveProposal(store, group_id, proposal);
  dropBatch(store, root, dir);
  return { group_id, proposal, is_outdated, is_saved };
}

/** Which examples are being read for a proposal now, and since when; for a page. */
export const openProposals = (root: string, groupId: string, now = new Date()): { ids: string[]; since: string | null } => openWork(root, "proposal", groupId, now);

/** When the window that proposes filters for a group showed its last sign of life: it prepared the step, or an answer was refused. Null when none is open. */
export const proposalTouchedAt = (root: string, groupId: string, now = new Date()): string | null => touchedAt(root, "proposal", groupId, now);

/** The user says that the window is closed: nothing is being read for a proposal any more. An answer that comes all the same is still taken. Gives how many were open. */
export const closeProposals = (store: Store, root: string, groupId: string): number => closeWork(store, root, "proposal", groupId);
