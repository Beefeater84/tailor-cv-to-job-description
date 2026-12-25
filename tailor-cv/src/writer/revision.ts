// Rewriting named places of cv.json: the findings the validator gives, and the changes the agent gives back.
import { ContractError, compileSchema, cvDraft } from "../contract/index.ts";
import type { CvDraft, TailoredCv } from "../contract/index.ts";

/** One thing to fix (ADR 43: a place that fails, with its evidence). */
export interface Finding {
  /** The rule card, for example "EXP-02"; null when a text says more than its units (it breaks no card). */
  rule: string | null;
  /** JSON pointer into cv.json: "/experience/0/bullets/2", "/summary/1", "/skills" for the whole list. */
  place: string;
  /** The words of the CV the finding is about; null when it is about something absent. */
  quote: string | null;
  /** What is wrong, in a sentence. */
  reason: string;
  /** Other places where the same thing can be fixed instead: a missing term fits in the skills or in a bullet. */
  or_at?: string[];
  /** Which check of the rule it is, when several can fail at one place: "skill:mreq-react". */
  check?: string;
  /** Given by code to every finding of a task: "f1". */
  id?: string;
}

/** A finding the writer cannot fix. */
export interface Unchanged {
  place: string;
  reason: string;
  /** The id of the finding; needed when several are about the place. */
  id?: string;
}

/** The findings an answer is about. */
export function findingsOf<F extends Pick<Finding, "place" | "or_at" | "id">>(findings: F[], { place, id }: Pick<Unchanged, "place" | "id">): F[] {
  return findings.filter((finding) => [finding.place, ...(finding.or_at ?? [])].includes(place) && (id === undefined || finding.id === id));
}

export interface Revision {
  changes: { place: string; value: unknown }[];
  unchanged: Unchanged[] | null;
}

const PLACE = { type: "string", pattern: "^(/[a-z_0-9]+)+$" };
const TEXT = { type: "string", pattern: "\\S" };

const FINDINGS_SCHEMA = {
  type: "array",
  minItems: 1,
  items: {
    type: "object",
    properties: { rule: { type: ["string", "null"], pattern: "\\S" }, place: PLACE, quote: { type: ["string", "null"], pattern: "\\S" }, reason: TEXT, or_at: { type: "array", minItems: 1, items: PLACE }, check: TEXT, id: TEXT },
    required: ["rule", "place", "quote", "reason"],
    additionalProperties: false,
  },
};

export const REVISION_SCHEMA = {
  type: "object",
  properties: {
    changes: {
      type: "array",
      description: "The new content of the named places; an empty list when nothing can be fixed.",
      items: {
        type: "object",
        properties: {
          place: { ...PLACE, description: "A place of findings.json or one under it." },
          value: {
            type: ["object", "array", "string", "null"],
            description: "The whole new value, in the shape this place has in cv.json; null takes an entry out of its list or leaves a section out.",
          },
        },
        required: ["place", "value"],
        additionalProperties: false,
      },
    },
    unchanged: {
      type: ["array", "null"],
      minItems: 1,
      description: "Findings that cannot be fixed with the facts of the profile; null when there are none.",
      items: {
        type: "object",
        properties: { place: PLACE, reason: { ...TEXT, description: "Which fact is missing." }, id: { ...TEXT, description: "The id of the finding; needed when several findings are about the place." } },
        required: ["place", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["changes", "unchanged"],
  additionalProperties: false,
};

const steps = (place: string): string[] => place.split("/").slice(1);
const isUnder = (place: string, parent: string): boolean => place === parent || place.startsWith(`${parent}/`);

function valueAt(draft: unknown, place: string): { holder: Record<string, unknown> | unknown[]; key: string } | null {
  const path = steps(place);
  const key = path.pop() ?? "";
  let holder = draft;
  for (const name of path) holder = (holder as Record<string, unknown> | null | undefined)?.[name];
  if (holder === null || typeof holder !== "object" || !Object.hasOwn(holder, key)) return null;
  return { holder: holder as Record<string, unknown>, key };
}

const findingsShape = compileSchema(FINDINGS_SCHEMA);

/** Checks findings against the CV they are about. */
export function checkFindings(value: unknown, cv: TailoredCv): Finding[] {
  const contract = "Findings";
  const wrong = findingsShape(value);
  if (wrong.length > 0) throw new ContractError(contract, wrong);
  const findings = value as Finding[];
  const draft = cvDraft(cv);
  const unknown = findings.flatMap(({ place, or_at = [] }, i) => [place, ...or_at].flatMap((at) => (valueAt(draft, at) ? [] : [`/${i}/place: cv.json has no "${at}"`])));
  if (unknown.length > 0) throw new ContractError(contract, unknown);
  return findings;
}

/** The CV with the changes made. Only the named places can change. Throws ContractError with every violation. */
export function applyRevision(cv: TailoredCv, findings: Pick<Finding, "place" | "or_at" | "id">[], { changes, unchanged }: Revision): CvDraft {
  const draft = structuredClone(cvDraft(cv));
  const violations: string[] = [];
  changes.forEach(({ place }, i) => {
    const at = `/changes/${i}/place`;
    if (!findings.some((finding) => [finding.place, ...(finding.or_at ?? [])].some((parent) => isUnder(place, parent)))) violations.push(`${at}: "${place}" is in no finding`);
    else if (!valueAt(draft, place)) violations.push(`${at}: cv.json has no "${place}"; to add an entry, give the whole list`);
    if (changes.some((other, j) => j !== i && isUnder(place, other.place) && (place !== other.place || j < i))) {
      violations.push(`${at}: "${place}" is changed twice`);
    }
  });
  unchanged?.forEach((entry, i) => {
    const about = findingsOf(findings, entry);
    if (about.length === 0) violations.push(`/unchanged/${i}: there is no such finding about "${entry.place}"`);
    else if (about.length > 1) violations.push(`/unchanged/${i}: ${about.length} findings are about "${entry.place}": give the id of one, and an entry for each (${about.map(({ id }) => id).join(", ")})`);
  });
  for (const finding of findings) {
    const { place, or_at } = finding;
    const places = [place, ...(or_at ?? [])];
    const answered = places.some((at) => changes.some((change) => isUnder(change.place, at) || isUnder(at, change.place))) || unchanged?.some((entry) => findingsOf([finding], entry).length > 0);
    if (!answered) violations.push(`/changes: nothing is said about "${place}"${finding.id ? ` (${finding.id})` : ""}: change it or put it in unchanged`);
  }
  if (violations.length > 0) throw new ContractError("Revision of cv.json", violations);

  const removed: { holder: unknown[]; key: number; place: string }[] = [];
  for (const { place, value } of changes) {
    const { holder, key } = valueAt(draft, place) as { holder: Record<string, unknown>; key: string };
    if (value === null && Array.isArray(holder)) removed.push({ holder, key: Number(key), place });
    else holder[key] = structuredClone(value);
  }
  // From the end, so that the places before keep their numbers.
  for (const { holder, key, place } of removed.sort((a, b) => b.key - a.key)) {
    holder.splice(key, 1);
    const list = valueAt(draft, place.replace(/\/\d+$/, ""));
    // An empty list is written as null (ADR 8).
    if (holder.length === 0 && list) (list.holder as Record<string, unknown>)[list.key] = null;
  }
  return draft;
}
