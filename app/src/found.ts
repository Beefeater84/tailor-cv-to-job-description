// The found list of a group: what a search has found, for the candidate to take or to hide.
import { ContractError } from "../../tailor-cv/src/contract/index.ts";
import { StorageError, addToGroup, addVacancy, findVacancy } from "../../tailor-cv/src/storage/index.ts";
import { toVacancyContract } from "../../vacancy-search/src/contract/index.ts";
import type { FoundMark, FoundVacancy, Posting } from "../../vacancy-search/src/contract/index.ts";
import { getFound, listFound, listMarks } from "../../vacancy-search/src/run/index.ts";
import { setMark, storeTogether } from "../../vacancy-search/src/storage/index.ts";
import type { MarkedVacancy, Store } from "../../vacancy-search/src/storage/index.ts";
import { HttpError } from "./http.ts";

export type Mark = FoundMark["mark"];

/** A found vacancy without its text. */
export interface FoundEntry extends Pick<FoundVacancy, "id" | "title" | "work_format" | "salary" | "seniority" | "years_of_experience" | "language" | "first_seen_at" | "last_seen_at"> {
  mark: Mark;
  /** The vacancy in the group; only with the mark `taken`. */
  vacancy_id: string | null;
  company: string;
  is_agency: boolean | null;
  /** The page of the vacancy with the text shown here; null when it is no web address. */
  url: string | null;
  places: string[];
  /** The latest date of its postings, `YYYY-MM-DD`. */
  published_on: string | null;
  sources: string[];
}

export interface FoundDetails extends FoundEntry {
  /** Markdown from outside: to be shown as text. */
  description: string;
  skills: string[] | null;
  postings: { source: string; url: string | null; places: string[]; published_on: string | null }[];
}

/** The address comes from outside: a link may not run a script. */
function webUrl(text: string | undefined): string | null {
  const url = text ? URL.parse(text) : null;
  return url && ["http:", "https:"].includes(url.protocol) ? url.href : null;
}

const placesOf = (postings: Posting[]): string[] => [...new Set(postings.flatMap(({ locations }) => locations?.map(({ text }) => text) ?? []))];

function entryOf({ mark: { mark, vacancy_id }, vacancy }: MarkedVacancy): FoundEntry {
  const { id, title, company, work_format, salary, seniority, years_of_experience, language, first_seen_at, last_seen_at, postings, description_posting: from } = vacancy;
  const main = postings.find(({ source, source_id }) => source === from.source && source_id === from.source_id);
  return {
    id, mark, vacancy_id, title, company: company.name, is_agency: company.is_agency, url: webUrl(main?.url), places: placesOf(postings),
    work_format, salary, seniority, years_of_experience, language,
    published_on: postings.flatMap(({ published_on }) => published_on ?? []).sort().at(-1) ?? null,
    first_seen_at, last_seen_at, sources: [...new Set(postings.map(({ source }) => source))],
  };
}

export const foundEntries = (store: Store, root: string, groupId: string, mark: Mark | null): FoundEntry[] => listFound(store, root, groupId, mark).map(entryOf);

export function foundDetails(store: Store, root: string, groupId: string, foundId: string): FoundDetails {
  const found = getFound(store, root, groupId, foundId);
  if (!found) throw new HttpError(404, "The found list of this group has no such vacancy");
  const { description, skills, postings } = found.vacancy;
  return {
    ...entryOf(found),
    description,
    skills,
    postings: postings.map((posting) => ({ source: posting.source, url: webUrl(posting.url), places: placesOf([posting]), published_on: posting.published_on })),
  };
}

export interface Taken {
  /** `added`: it came into the group just now. False when the group had it already, so there is nothing to take back. */
  taken: { id: string; vacancy_id: string; added: boolean }[];
  /** The others are taken all the same. */
  failed: { id: string; error: string }[];
}

/**
 * The id under which the vacancy is stored. A copy that is there already is kept as it is, for example one the vacancy
 * reader made: it can say more than the source, and the results of other groups are made from it.
 */
function storedId(root: string, { vacancy }: MarkedVacancy): string {
  const contract = toVacancyContract(vacancy);
  return findVacancy(root, [contract.source_url, ...vacancy.postings.map(({ url }) => url)]) ?? addVacancy(root, contract).id;
}

/**
 * Puts found vacancies into the group: each is stored, marked, and then all are added to `group.json`. A mark counts only
 * while the group has the vacancy, so after a crash at any point a vacancy is either in the group and taken, or new.
 */
export function takeFound(store: Store, root: string, groupId: string, foundIds: string[]): Taken {
  const taken: Taken["taken"] = [];
  const failed: Taken["failed"] = [];
  const fresh: string[] = [];
  for (const id of new Set(foundIds)) {
    const found = getFound(store, root, groupId, id);
    if (!found) {
      failed.push({ id, error: "The found list of this group has no such vacancy" });
    } else if (found.mark.mark === "taken") {
      taken.push({ id, vacancy_id: found.mark.vacancy_id, added: false });
    } else {
      try {
        const vacancy_id = storedId(root, found);
        setMark(store, groupId, { found_vacancy_id: id, mark: "taken", vacancy_id });
        fresh.push(vacancy_id);
        taken.push({ id, vacancy_id, added: true });
      } catch (error) {
        if (!(error instanceof StorageError || error instanceof ContractError)) console.error(error);
        failed.push({ id, error: (error as Error).message });
      }
    }
  }
  if (fresh.length > 0) addToGroup(root, groupId, fresh);
  return { taken, failed };
}

/** Hides found vacancies or shows them again, all or none. */
export function markFound(store: Store, root: string, groupId: string, foundIds: string[], mark: "new" | "hidden"): void {
  const marks = new Map(listMarks(store, root, groupId).map((known) => [known.found_vacancy_id, known.mark]));
  for (const id of foundIds) {
    if (!marks.has(id)) throw new HttpError(404, "The found list of this group has no such vacancy");
    if (marks.get(id) === "taken") throw new HttpError(409, "This vacancy is in the group. Remove it from the group first");
  }
  storeTogether(store, () => {
    for (const id of foundIds) setMark(store, groupId, { found_vacancy_id: id, mark, vacancy_id: null });
  });
}
