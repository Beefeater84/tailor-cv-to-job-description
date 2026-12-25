// The texts of a CV with their places, and what code can say about words, numbers and the region.
import type { CandidateProfile, CvDraft } from "../contract/index.ts";
import { hasTerm } from "../contract/index.ts";

export type LineKind = "title" | "summary" | "competency" | "skill" | "intro" | "bullet" | "line" | "hobby";

/** A text of the CV with what it cites. */
export interface Line {
  /** JSON pointer to the entry with the text: "/summary/1", "/experience/0/bullets/2". */
  at: string;
  kind: LineKind;
  text: string;
  units: string[];
  requirements: string[];
  /** The job or the project outside jobs it stands under. */
  owner: string | null;
}

export function cvLines(cv: CvDraft): Line[] {
  const lines: Line[] = [];
  const add = (at: string, kind: LineKind, line: { text: string; units: string[]; requirements?: string[] | null }, owner: string | null = null): void =>
    void lines.push({ at, kind, text: line.text, units: line.units, requirements: line.requirements ?? [], owner });
  add("/header/title", "title", cv.header.title);
  cv.summary.forEach((line, i) => add(`/summary/${i}`, "summary", line));
  cv.competencies?.forEach((line, i) => add(`/competencies/${i}`, "competency", line));
  cv.skills?.forEach((line, i) => add(`/skills/${i}`, "skill", line));
  cv.experience?.forEach((entry, i) => {
    if (entry.type === "line") return add(`/experience/${i}`, "line", entry);
    if (entry.intro) add(`/experience/${i}/intro`, "intro", entry.intro, entry.job_id);
    entry.bullets?.forEach((line, j) => add(`/experience/${i}/bullets/${j}`, "bullet", line, entry.job_id));
  });
  cv.projects?.forEach((entry, i) => {
    add(`/projects/${i}/intro`, "intro", entry.intro, entry.project_id);
    entry.bullets?.forEach((line, j) => add(`/projects/${i}/bullets/${j}`, "bullet", line, entry.project_id));
  });
  cv.hobbies?.forEach((line, i) => add(`/hobbies/${i}`, "hobby", line));
  return lines;
}

/** The kinds whose wording is the writer's: the style rules look at these, not at lists and copied facts. */
export const WORDED: LineKind[] = ["summary", "intro", "bullet", "line"];

/** What stands at a JSON pointer; undefined when there is nothing. */
export function valueAt(value: unknown, pointer: string): unknown {
  return pointer
    .split("/")
    .slice(1)
    .reduce<unknown>((at, key) => (at !== null && typeof at === "object" && Object.hasOwn(at, key) ? (at as Record<string, unknown>)[key] : undefined), value);
}

/** Every string in a value with its JSON pointer. */
export function pointersOf(value: unknown, at = ""): [string, string][] {
  if (typeof value === "string") return [[at, value]];
  return value !== null && typeof value === "object" ? Object.entries(value).flatMap(([key, child]) => pointersOf(child, `${at}/${key}`)) : [];
}

/** Every string in a value, in order. */
export function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(textsIn) : [];
}

/** Words in lower case without punctuation; "C#", "C++" and "Node.js" stay whole. */
export function wordsOf(text: string): string[] {
  return (text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}](?:[\p{L}\p{N}+#]|[.'’/-](?=[\p{L}\p{N}]))*/gu) ?? []);
}

/** Words with every known term as one word: a long name is not a copied sentence. */
function termWords(text: string, terms: string[][]): string[] {
  const words = wordsOf(text);
  const result: string[] = [];
  for (let i = 0; i < words.length; ) {
    const term = terms.find((candidate) => candidate.every((word, j) => words[i + j] === word));
    result.push(term ? term.join(" ") : (words[i] ?? ""));
    i += term?.length ?? 1;
  }
  return result;
}

/** The longest run of words of `text` that is also in a source, when it has at least `least` words (GEN-12). */
export function copiedRun(text: string, sources: string[], terms: string[], least: number): string | null {
  const known = terms.map(wordsOf).filter(({ length }) => length > 1).sort((a, b) => b.length - a.length);
  const words = termWords(text, known);
  let best: string[] = [];
  for (const source of sources) {
    const other = termWords(source, known);
    for (let i = 0; i < words.length; i++) {
      for (let j = 0; j < other.length; j++) {
        let length = 0;
        while (i + length < words.length && words[i + length] === other[j + length]) length++;
        if (length > best.length) best = words.slice(i, i + length);
      }
    }
  }
  return best.length >= least ? best.join(" ") : null;
}

/** The longest run of `own` that stands in `other` in the same order without a gap. */
export function commonRun(own: string[], other: string[]): string[] {
  let best: string[] = [];
  own.forEach((_, i) =>
    other.forEach((__, j) => {
      let length = 0;
      while (i + length < own.length && own[i + length] === other[j + length]) length++;
      if (length > best.length) best = own.slice(i, i + length);
    }),
  );
  return best;
}

const EU = [
  "eu", "european union", "austria", "belgium", "bulgaria", "croatia", "cyprus", "czechia", "czech republic", "denmark", "estonia", "finland", "france",
  "germany", "greece", "hungary", "ireland", "italy", "latvia", "lithuania", "luxembourg", "malta", "netherlands", "poland", "portugal", "romania",
  "slovakia", "slovenia", "spain", "sweden",
];

/** GEN-09: whether every place of the region is in the EU. Another, a mixed or a missing region is not. */
export function isEuRegion(region: string | null): boolean {
  const places = (region ?? "").toLowerCase().split(/[,;/+&()]|\band\b|\bor\b/).map((place) => place.replace(/^\s*the\s+/, "").trim()).filter(Boolean);
  return places.length > 0 && places.every((place) => EU.includes(place));
}

/** Minutes from UTC that an IANA time zone has in winter and in summer; null when it is not one. */
export function zoneOffsets(zone: string): number[] | null {
  try {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
    return ["2026-01-15", "2026-07-15"].map((day) => {
      const name = format.formatToParts(new Date(`${day}T12:00:00Z`)).find(({ type }) => type === "timeZoneName")?.value ?? "";
      return offsetIn(name.replace("GMT", "UTC")) ?? 0;
    });
  } catch {
    return null;
  }
}

/** The offset a text names, "CET (UTC+1)" gives 60; null when it names none. */
export function offsetIn(text: string): number | null {
  const [, sign, hours, minutes] = /(?:UTC|GMT)\s*([+\-−–])\s*(\d{1,2})(?::?(\d{2}))?/i.exec(text) ?? [];
  if (!sign || !hours) return null;
  return (sign === "+" ? 1 : -1) * (Number(hours) * 60 + Number(minutes ?? 0));
}

/** The names of the companies in a text. */
export const namesIn = (text: string, names: string[]): string[] => names.filter((name) => hasTerm(text, name));

/** Every text of the units, for the numbers a line may use. */
export function unitTexts(profile: CandidateProfile, refs: string[]): string[] {
  const jobs = profile.jobs ?? [];
  const byId = new Map<string, unknown>([
    ...jobs.map((job) => [job.id, { ...job, projects: null }] as const),
    ...jobs.flatMap((job) => job.projects.map((project) => [project.id, project] as const)),
    ...[...(profile.projects ?? []), ...(profile.achievements ?? []), ...(profile.skills ?? []), ...(profile.period_notes ?? [])].map((unit) => [unit.id, unit] as const),
  ]);
  const decisions = (profile.decisions ?? []).filter((decision) => decision.refs?.some((ref) => refs.includes(ref))).map(({ subject }) => subject);
  return [
    ...refs.flatMap((ref) => {
      const unit = byId.get(ref) ?? valueAt(profile, `/${ref}`);
      if (unit === null || typeof unit !== "object") return [];
      // Dates of records and links are not facts of the candidate; the quote of a source CV is.
      const facts = Object.entries(unit).filter(([key]) => !["origin", "id", "link", "evidence"].includes(key));
      return [...textsIn(facts.map(([, value]) => value as unknown)), ...textsIn((unit as { origin?: { quote?: unknown } }).origin?.quote)];
    }),
    ...decisions,
  ];
}
