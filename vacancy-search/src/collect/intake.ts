// Takes the pages a source gives, applies the filters left to code, and stores each posting in the vacancy it belongs to.
import { ContractError, SEARCH_VERSION, foundVacancyId, siteOf, validateFoundVacancy } from "../contract/index.ts";
import type { FilterUse, FoundVacancy, Posting, PostingLocation, Range, RunCounts, SearchFilters } from "../contract/index.ts";
import { countAddedByRun, findPostingOwner, findSameName, getFoundVacancy, isInGroup, saveFoundToGroup, storeTogether } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { locationCountries, postingFilter } from "./filters.ts";
import { ALIKE, likeness, textWords } from "./likeness.ts";
import type { TextWords } from "./likeness.ts";
import { toMarkdown } from "./markdown.ts";
import type { CollectedPosting, SourcePage } from "./source.ts";

/** A longer text is not a vacancy. It is not cut, because a cut text would look complete. */
const MAX_TEXT_LENGTH = 200_000;

export interface IntakeOptions {
  /** `source` of the postings: the name of the source. */
  source: string;
  groupId: string;
  /** Id of the run; a run that is continued keeps it, so that its limit counts what it added before. */
  runId: string;
  filters: SearchFilters;
  /** Of the plan of the run; only `by_code` is applied here. */
  filterUse: FilterUse;
  /** `started_at` of the run. A run that is continued keeps it, so that its vacancies stay new and its days the same. */
  startedAt: string;
}

/** A posting that cannot be stored. It does not stop the run. */
export interface SkippedPosting {
  source_id: string;
  reason: string;
}

export interface IntakeResult {
  /** The counts of the run up to now, ready for the run record. */
  counts: RunCounts;
  /** Those of this page. They are in `received` and in no other count. */
  skipped: SkippedPosting[];
}

export interface Intake {
  /**
   * Stores a page, all of it or nothing. When it returns, a crash does not lose the page. After an error the counts are
   * not reliable: continue the run with a new intake.
   */
  add(page: SourcePage, options?: { now?: Date }): IntakeResult;
}

function oneLine(text: string | null): string | null {
  return text?.toWellFormed().replace(/\s+/g, " ").trim() || null;
}

function cleanRange<T extends Range>(range: T | null): T | null {
  if (!range) return null;
  const { min, max } = range;
  const known = [min, max].filter((value) => value !== null);
  if (known.length === 0 || known.some((value) => !Number.isFinite(value) || value < 0)) return null;
  return min !== null && max !== null && min > max ? null : range;
}

function cleanSizes(range: Range | null): Range | null {
  const clean = cleanRange(range);
  return clean && [clean.min, clean.max].every((value) => value === null || Number.isInteger(value)) ? clean : null;
}

function cleanDay(day: string | null): string | null {
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day) ? day : null;
}

/** A list without blank and repeated items; null when nothing is left. */
function cleanList<T>(items: T[] | null, clean: (item: T) => T | null): T[] | null {
  const unique = new Map((items ?? []).flatMap((item) => {
    const value = clean(item);
    return value === null ? [] : [[JSON.stringify(value), value] as const];
  }));
  return unique.size > 0 ? [...unique.values()] : null;
}

function cleanLocation(location: PostingLocation): PostingLocation | null {
  const text = oneLine(location.text) ?? oneLine(location.city);
  if (!text) return null;
  const countries = locationCountries({ ...location, text });
  return { text, city: oneLine(location.city), country: countries?.size === 1 ? [...countries][0]! : null };
}

/** The posting with its optional values brought to the form of the contract, before the filters look at them. */
function cleanPosting(posting: CollectedPosting): CollectedPosting {
  const website = posting.company.website?.trim() ?? "";
  return {
    ...posting,
    source_id: posting.source_id.trim(),
    url: URL.canParse(posting.url) ? new URL(posting.url).href : posting.url,
    title: oneLine(posting.title) ?? "",
    company: {
      name: oneLine(posting.company.name) ?? "",
      website: /^https?:/i.test(website) && siteOf(website) !== null ? new URL(website).href : null,
      size: cleanSizes(posting.company.size),
      industry: oneLine(posting.company.industry),
      is_agency: posting.company.is_agency,
    },
    locations: cleanList(posting.locations, cleanLocation),
    language: posting.language && /^[a-z]{2}$/.test(posting.language) ? posting.language : null,
    seniority: oneLine(posting.seniority),
    years_of_experience: cleanSizes(posting.years_of_experience),
    salary: posting.salary && /^[A-Z]{3}$/.test(posting.salary.currency) ? cleanRange(posting.salary) : null,
    skills: cleanList(posting.skills, oneLine),
    published_on: cleanDay(posting.published_on),
    expires_on: cleanDay(posting.expires_on),
  };
}

/** The found vacancy of one posting, with the id for the case that nothing like it is stored. */
function toFoundVacancy(source: string, posting: CollectedPosting, seenAt: string): FoundVacancy {
  const { source_id, url, title, company, text, locations, published_on, expires_on } = posting;
  if (text.value.length > MAX_TEXT_LENGTH) throw new ContractError("Posting", [`/text: is longer than ${MAX_TEXT_LENGTH} characters`]);
  const publication: Posting = { source, source_id, url, locations, published_on, expires_on };
  const { language, work_format, seniority, years_of_experience, salary, skills } = posting;
  return validateFoundVacancy({
    schema_version: SEARCH_VERSION,
    id: foundVacancyId(company.name, title),
    title,
    company,
    description: toMarkdown(text),
    description_posting: { source, source_id },
    language,
    work_format,
    seniority,
    years_of_experience,
    salary,
    skills,
    first_seen_at: seenAt,
    last_seen_at: seenAt,
    postings: [publication],
  });
}

/**
 * Opens the intake of one run. It keeps the counts of the run in memory. To continue a run, open a new one with the
 * same options and give it all pages again: what is stored already is only updated, and the counts come out the same.
 */
export function openIntake(store: Store, options: IntakeOptions): Intake {
  const { source, groupId, runId, filters, filterUse, startedAt } = options;
  const dropReason = postingFilter(filters, filterUse.by_code ?? [], new Date(startedAt));
  const counts: RunCounts = { received: 0, new: 0, known: 0, dropped: 0 };
  /** The vacancies this run has counted: several postings of one are counted once. */
  const counted = new Set<string>();

  // Vacancies the group has already do not count: otherwise a second run over the same postings would never reach new ones.
  let room = filterUse.by_code?.includes("limit") ? filters.limit - countAddedByRun(store, groupId, runId) : Infinity;

  /** `texts` holds the words of stored vacancies while a page is stored, so that each text is read once. */
  function findId(found: FoundVacancy, incoming: TextWords, texts: Map<string, TextWords>): string {
    const { source_id } = found.postings[0]!;
    // A stored posting stays where it is, also when its title or text has changed.
    const owner = findPostingOwner(store, source, source_id);
    if (owner !== null) return owner;
    // The vacancy with this id is looked at too: its postings can all have another title now.
    const candidates = new Set([...findSameName(store, found.company.name, found.title), found.id]);
    let best: { id: string; likeness: number } | null = null;
    let idIsFree = false;
    for (const id of candidates) {
      let stored = texts.get(id);
      if (!stored) {
        const vacancy = getFoundVacancy(store, id);
        if (!vacancy) {
          idIsFree = true;
          continue;
        }
        texts.set(id, (stored = textWords(vacancy.description)));
      }
      const value = likeness(incoming, stored);
      if (value >= ALIKE && value > (best?.likeness ?? 0)) best = { id, likeness: value };
    }
    if (best) return best.id;
    return idIsFree ? found.id : foundVacancyId(found.company.name, found.title, JSON.stringify([source, source_id]));
  }

  /** Stores the posting in its vacancy. False when the vacancy would be a new one of the group above the limit. */
  function save(found: FoundVacancy, texts: Map<string, TextWords>): boolean {
    const incoming = textWords(found.description);
    const id = findId(found, incoming, texts);
    if (room <= 0 && !isInGroup(store, groupId, id)) return false;
    const { saved, added } = saveFoundToGroup(store, groupId, [{ ...found, id }], runId);
    room -= added.length;
    const { status, vacancy } = saved[0]!;
    texts.delete(id);
    if (vacancy.description === found.description) texts.set(id, incoming);
    if (counted.has(id)) return true;
    counted.add(id);
    // A continued run finds what it stored before it was interrupted: that is still new, when this source stored it.
    const isNew = status === "new" || (Date.parse(vacancy.first_seen_at) >= Date.parse(startedAt) && vacancy.postings[0]!.source === source);
    counts[isNew ? "new" : "known"]++;
    return true;
  }

  return {
    add({ postings, skipped: unreadable }, { now = new Date() } = {}) {
      const skipped: SkippedPosting[] = [];
      const accepted: FoundVacancy[] = [];
      let dropped = 0;
      for (const raw of postings) {
        const posting = cleanPosting(raw);
        // Before the filters: a posting without a title would count as one with the wrong title.
        const missing = (["source_id", "title"] as const).filter((key) => !posting[key]);
        if (missing.length > 0) {
          skipped.push({ source_id: posting.source_id, reason: `has no ${missing.join(" and no ")}` });
          continue;
        }
        if (dropReason(posting) !== null) {
          dropped++;
          continue;
        }
        try {
          accepted.push(toFoundVacancy(source, posting, now.toISOString()));
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          skipped.push({ source_id: posting.source_id, reason: error.violations.join("; ").slice(0, 500) });
        }
      }
      // Finding the vacancy of a posting and storing it is one step: another run may store the same vacancy meanwhile.
      storeTogether(store, () => {
        const texts = new Map<string, TextWords>();
        for (const found of accepted) if (!save(found, texts)) dropped++;
      });
      counts.received += postings.length + unreadable;
      counts.dropped += dropped;
      return { counts: { ...counts }, skipped };
    },
  };
}
