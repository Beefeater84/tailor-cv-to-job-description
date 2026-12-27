// What the groups page shows, collected from `data/`. The page decides nothing: states, counts and the next step come
// from the storage and the writer.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { profileUnits } from "../contract/index.ts";
import type { CheckResult, CvDraft, GroupMatch, Priority } from "../contract/index.ts";
import { cvDraft } from "../contract/index.ts";
import { groupDir, isBroken, isSafeId } from "../storage/files.ts";
import { StorageError, groupStatus, listGroups, listVacancies, readAnalysis, readCv, readMatch, readPdfReport, readProfile, readReport, readRequirements, readVacancy } from "../storage/index.ts";
import type { GroupStatus, StepStatus } from "../storage/index.ts";
import { requireGroup } from "../storage/read.ts";
import { nextStep } from "../writer/index.ts";
import type { NextStep } from "../writer/index.ts";

/** "unknown": something else in the group cannot be read, so nobody can say. */
export type State = StepStatus["state"] | "unknown";

export interface GroupEntry {
  id: string;
  name: string;
  vacancies: number;
  cv: State;
  next: NextStep["step"] | null;
  /** Why the group cannot be shown. */
  error: string | null;
}

export interface VacancyEntry {
  id: string;
  title: string | null;
  company: string | null;
  /** null when it is no web address. */
  url: string | null;
  fetched_at: string | null;
  error: string | null;
}

export interface RequirementEntry {
  id: string;
  text: string;
  priority: Priority;
  count: number;
  must_have_count: number;
  status: GroupMatch["matches"][number]["status"] | null;
  missing: string | null;
  /** What of the profile shows it. */
  shown_by: string[];
  quotes: { vacancy: string; priority: Priority; quote: string }[];
}

export interface ReportView {
  verdict: "blocked" | "failed" | "passed";
  preliminary: boolean;
  scores: { cv: number | null; style: number | null };
  unbacked: { quote: string | null; reason: string }[];
  fails: { rule: string; title: string; weight: number; quote: string | null; reason: string | null }[];
  questions: { rule: string; reason: string | null }[];
}

export interface GroupView {
  id: string;
  name: string;
  next: Pick<NextStep, "step" | "why"> | null;
  /** group.json itself cannot be read: nothing below is known. */
  unreadable: boolean;
  /** What stops the next step, for example a broken file; the rest is still shown. */
  error: string | null;
  /** Files that are there and cannot be read: not the same as missing. */
  broken: { requirements: string | null; cv: string | null };
  vacancies: (VacancyEntry & { analysis: State })[];
  requirements: { state: State; match: State; vacancy_count: number; list: RequirementEntry[] } | null;
  cv: { state: State; reasons: string[]; created_at: string; content: CvDraft } | null;
  report: (ReportView & { state: State }) | null;
  /** `current`: the file is a print of this cv.json. `version` changes with the file. */
  pdf: { current: boolean; version: string } | null;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const logged = new Set<string>();

/** An error nobody planned for goes to the window of the server too, once: the page asks every two seconds. */
function logOnce(error: unknown): void {
  if (isBroken(error) || error instanceof StorageError || logged.has(messageOf(error))) return;
  logged.add(messageOf(error));
  console.error(error);
}

/**
 * A value of `data/`, or null with the reason. Any reason: a broken, a locked or a missing file of one group must not
 * take the other groups from the page.
 */
function attempt<T>(read: () => T): { value: T; error: null } | { value: null; error: string } {
  try {
    return { value: read(), error: null };
  } catch (error) {
    logOnce(error);
    return { value: null, error: messageOf(error) };
  }
}

export function groupEntries(root: string): GroupEntry[] {
  return listGroups(root).map(({ id, group, error }): GroupEntry => {
    if (!group) return { id, name: id, vacancies: 0, cv: "missing", next: null, error };
    const next = attempt(() => nextStep(root, id));
    const status = attempt(() => groupStatus(root, id));
    return { id, name: group.name, vacancies: group.vacancy_ids?.length ?? 0, cv: status.value?.cv.state ?? "unknown", next: next.value?.step ?? null, error: next.error ?? status.error };
  });
}

function vacancyEntry(root: string, id: string): VacancyEntry {
  const { value, error } = attempt(() => readVacancy(root, id));
  const analysis = quiet(() => readAnalysis(root, id));
  const url = value ? URL.parse(value.source_url) : null;
  return {
    id,
    title: analysis?.title?.value ?? value?.title ?? null,
    company: analysis?.company?.value ?? value?.company ?? null,
    // The address comes from a file: a link may not run a script.
    url: url && ["http:", "https:"].includes(url.protocol) ? url.href : null,
    fetched_at: value?.fetched_at ?? null,
    error: error ?? (value ? null : "The vacancy is gone from data/vacancies/"),
  };
}

const quiet = <T>(read: () => T | null): T | null => attempt(read).value;

/** The saved vacancies, to put into a group. */
export const vacancyEntries = (root: string): VacancyEntry[] => listVacancies(root).map((id) => vacancyEntry(root, id));

function requirementsView(root: string, groupId: string, status: GroupStatus | null): GroupView["requirements"] {
  const requirements = quiet(() => readRequirements(root, groupId));
  if (!requirements) return null;
  const match = quiet(() => readMatch(root, groupId));
  const profile = quiet(() => readProfile(root));
  const labels = new Map(profile ? profileUnits(profile).map(({ ref, label }) => [ref, label]) : []);
  const vacancies = new Map<string, { name: string; quotes: Map<string, { priority: Priority; quote: string }> }>();
  for (const id of new Set(requirements.requirements.flatMap(({ members }) => members.map(({ vacancy_id }) => vacancy_id)))) {
    const { company, title } = vacancyEntry(root, id);
    const analysis = quiet(() => readAnalysis(root, id));
    vacancies.set(id, { name: company ?? title ?? id, quotes: new Map(analysis?.requirements.map((entry) => [entry.id, entry])) });
  }
  return {
    state: status?.requirements.state ?? "unknown",
    match: status?.match.state ?? "unknown",
    vacancy_count: requirements.vacancy_count,
    list: requirements.requirements.map(({ id, text, priority, vacancy_count: count, must_have_count, members }): RequirementEntry => {
      const found = match?.matches.find(({ requirement_id }) => requirement_id === id);
      return {
        id,
        text,
        priority,
        count,
        must_have_count,
        status: found?.status ?? null,
        missing: found?.missing ?? null,
        shown_by: (found?.units ?? []).map((unit) => labels.get(unit) ?? unit),
        quotes: members.flatMap(({ vacancy_id, requirement_id }) => {
          const vacancy = vacancies.get(vacancy_id);
          const entry = vacancy?.quotes.get(requirement_id);
          return vacancy && entry ? [{ vacancy: vacancy.name, priority: entry.priority, quote: entry.quote }] : [];
        }),
      };
    }),
  };
}

function reportView(root: string, groupId: string): ReportView | null {
  const report = quiet(() => readReport(root, groupId));
  if (!report) return null;
  const { verdict, preliminary, scores, unbacked, rules } = report;
  // GEN-05 only repeats other rules where it has no place of its own.
  const having = (result: CheckResult) =>
    [...rules].sort((a, b) => b.weight - a.weight).flatMap(({ rule, title, weight, places }) =>
      (places ?? []).filter((place) => place.result === result && !(rule === "GEN-05" && place.checked_by !== "pdf")).map(({ quote, reason }) => ({ rule, title, weight, quote, reason })),
    );
  return {
    verdict,
    preliminary,
    scores,
    unbacked: (unbacked ?? []).map(({ quote, reason }) => ({ quote, reason })),
    fails: having("fail"),
    questions: having("not_asked").map(({ rule, reason }) => ({ rule, reason })),
  };
}

/** The PDF of a group, or null when there is none. */
export function readGroupPdf(root: string, groupId: string): Buffer | null {
  if (!isSafeId(groupId)) return null;
  const path = join(groupDir(root, groupId), "CV.pdf");
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path) : null;
}

export function groupView(root: string, groupId: string): GroupView {
  // A broken group is shown as such; one that does not exist is an error.
  if (!existsSync(join(groupDir(root, groupId), "group.json"))) throw new StorageError("not_found", `Group not found: ${groupId}`);
  const { value: group, error } = attempt(() => requireGroup(root, groupId));
  if (!group) return { id: groupId, name: groupId, next: null, unreadable: true, error, broken: { requirements: null, cv: null }, vacancies: [], requirements: null, cv: null, report: null, pdf: null };
  const status = attempt(() => groupStatus(root, groupId));
  const next = attempt(() => nextStep(root, groupId));
  const { value: cv, error: brokenCv } = attempt(() => readCv(root, groupId));
  const report = reportView(root, groupId);
  const pdf = quiet(() => readPdfReport(root, groupId));
  return {
    id: groupId,
    name: group.name,
    next: next.value && { step: next.value.step, why: next.value.why },
    unreadable: false,
    error: next.error ?? status.error,
    broken: { requirements: attempt(() => readRequirements(root, groupId)).error, cv: brokenCv },
    vacancies: (group.vacancy_ids ?? []).map((id) => ({
      ...vacancyEntry(root, id),
      analysis: status.value?.analyses.find(({ vacancy_id }) => vacancy_id === id)?.state ?? "unknown",
    })),
    requirements: requirementsView(root, groupId, status.value),
    cv: cv && { state: status.value?.cv.state ?? "unknown", reasons: status.value?.cv.reasons ?? [], created_at: cv.created_at, content: cvDraft(cv) },
    report: report && { ...report, state: status.value?.report.state ?? "unknown" },
    pdf: existsSync(join(groupDir(root, groupId), "CV.pdf")) ? { current: pdf !== null, version: pdf?.pdf.sha256 ?? "old" } : null,
  };
}

