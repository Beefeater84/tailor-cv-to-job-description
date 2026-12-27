// Takes the pages a source gives, applies the filters left to code, and stores each posting in the vacancy it belongs to.
import { ContractError, SEARCH_VERSION, companyKey, foundVacancyId, languageKey, siteOf, vacancyKey, validateFoundVacancy } from "../contract/index.ts";
import type { FilterUse, FoundVacancy, Posting, PostingLocation, Range, RunCounts, SearchFilters } from "../contract/index.ts";
import { countAddedByRun, findPostingOwner, findSameName, getFoundVacancy, isAddedByRun, isInGroup, listCompanyVacancies, saveFoundToGroup, storeTogether } from "../storage/index.ts";
import type { Store } from "../storage/index.ts";
import { locationCountries, postingFilter } from "./filters.ts";
import { openingText, paragraphsOf, sameOpening } from "./likeness.ts";
import type { OpeningText } from "./likeness.ts";
import { toMarkdown } from "./markdown.ts";
import type { CollectedPosting, RawText, SourcePage } from "./source.ts";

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
  /** Those of this page. They are in the count `skipped`, together with the records the source could not read. */
  skipped: SkippedPosting[];
}

/** A page that is filtered and converted, and not stored yet. */
export interface PreparedPage {
  accepted: { found: FoundVacancy; text: OpeningText }[];
  received: number;
  dropped: number;
  /** Records the source could not read. */
  unreadable: number;
  skipped: SkippedPosting[];
}

/** A company that gives many postings of a run under different titles. */
export interface CrowdingCompany {
  name: string;
  /** Its postings and all postings that the run received. */
  postings: number;
  of: number;
}

export interface Intake {
  /** Filters and converts a page. This takes most of the time, so it is done before the database is locked. */
  prepare(page: SourcePage, options?: { now?: Date }): PreparedPage;
  /**
   * Stores a prepared page, all of it or nothing, together with what `alongside` stores: it gets the counts of the run.
   * When it returns, a crash does not lose the page. After an error the intake is as it was, and the page can be stored
   * again.
   */
  store(page: PreparedPage, alongside?: (counts: RunCounts) => void): IntakeResult;
  /** `prepare` and `store` together. */
  add(page: SourcePage, options?: { now?: Date }): IntakeResult;
  /** The company that takes the most room in what the run received up to now, when it takes much. */
  crowdingCompany(): CrowdingCompany | null;
}

/** A company crowds a search with at least this many titles and this share of the postings. */
const CROWDING_TITLES = 4;
const CROWDING_SHARE = 0.25;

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

/** The URL with the characters encoded that `URL` lets pass and the contract does not: "|", "[", "]", "^" and a lone "%". */
function encodeUrl(url: string): string {
  const { href, pathname, search, hash } = new URL(url);
  const start = href.slice(0, href.length - pathname.length - search.length - hash.length);
  const rest = href.slice(start.length);
  return start + rest.replace(/%(?![\da-f]{2})/gi, "%25").replace(/[^\w\-.~:/?#@!$&'()*+,;=%]/g, encodeURIComponent).replace(/(?<=#.*)#/g, "%23");
}

/** Null for a website the contract does not take. It is only extra information, so it is not repaired. */
function cleanWebsite(website: string | null): string | null {
  const text = website?.trim() ?? "";
  if (!/^https?:/i.test(text) || siteOf(text) === null) return null;
  const { href } = new URL(text);
  return encodeUrl(href) === href ? href : null;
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
  return {
    ...posting,
    source_id: posting.source_id.trim(),
    url: URL.canParse(posting.url) ? encodeUrl(posting.url) : posting.url,
    title: oneLine(posting.title) ?? "",
    company: {
      name: oneLine(posting.company.name) ?? "",
      website: cleanWebsite(posting.company.website),
      size: cleanSizes(posting.company.size),
      industry: oneLine(posting.company.industry),
      is_agency: posting.company.is_agency,
    },
    locations: cleanList(posting.locations, cleanLocation),
    language: posting.language && /^[a-z]{2}$/.test(posting.language) ? languageKey(posting.language) : null,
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
 * Which paragraphs a company puts into texts with different titles. Its texts are those of the source, also the ones that
 * no filter lets pass, and the stored ones. They are read only for a company with two postings of one name.
 */
class CompanyTexts {
  /** The postings of the source by company, how many have each name, and how many are read. */
  private seen = new Map<string, { postings: CollectedPosting[]; names: Map<string, number>; read: number }>();
  /** For each paragraph of a company the name of its vacancy, or null when several have it. */
  private paragraphs = new Map<string, Map<string, string | null>>();
  private siblings: CollectedPosting[] | undefined;

  constructor(private readonly store: Store) {}

  /** Takes the postings of a page, or all of its companies when the source has them. */
  see({ postings, siblings }: SourcePage): void {
    if (siblings) {
      if (siblings === this.siblings) return;
      // The companies before do not come again, and their texts can take a hundred megabytes.
      this.seen.clear();
      this.paragraphs.clear();
    }
    this.siblings = siblings;
    for (const posting of siblings ?? postings) {
      const key = companyKey(posting.company.name);
      const known = this.seen.get(key) ?? { postings: [], names: new Map<string, number>(), read: 0 };
      const name = vacancyKey(posting.company.name, posting.title);
      known.postings.push(posting);
      known.names.set(name, (known.names.get(name) ?? 0) + 1);
      this.seen.set(key, known);
    }
  }

  /** Reads what is known about the company, when another posting may have this name. It takes up to a second. */
  learn({ company, title }: FoundVacancy): void {
    const key = companyKey(company.name);
    const name = vacancyKey(company.name, title);
    const seen = this.seen.get(key);
    if ((seen?.names.get(name) ?? 0) < 2 && findSameName(this.store, company.name, title).length === 0) return;
    let paragraphs = this.paragraphs.get(key);
    const add = (vacancy: string, text: RawText): void => {
      for (const paragraph of paragraphsOf(text)) {
        const known = paragraphs!.get(paragraph);
        if (known === undefined) paragraphs!.set(paragraph, vacancy);
        else if (known !== vacancy) paragraphs!.set(paragraph, null);
      }
    };
    if (!paragraphs) {
      this.paragraphs.set(key, (paragraphs = new Map()));
      for (const stored of listCompanyVacancies(this.store, company.name)) add(vacancyKey(stored.company.name, stored.title), { format: "text", value: stored.description });
    }
    for (; seen && seen.read < seen.postings.length; seen.read++) {
      const posting = seen.postings[seen.read]!;
      if (posting.text.value.length <= MAX_TEXT_LENGTH) add(vacancyKey(posting.company.name, posting.title), posting.text);
    }
  }

  isShared(company: string): (paragraph: string) => boolean {
    const paragraphs = this.paragraphs.get(companyKey(company));
    return (paragraph) => paragraphs?.get(paragraph) === null;
  }
}

/**
 * Opens the intake of one run. It keeps the counts of the run in memory. To continue a run, open a new one with the
 * same options and give it all pages again: what is stored already is only updated, and the counts come out the same.
 */
export function openIntake(store: Store, options: IntakeOptions): Intake {
  const { source, groupId, runId, filters, filterUse, startedAt } = options;
  const dropReason = postingFilter(filters, filterUse.by_code ?? [], new Date(startedAt));
  const companyTexts = new CompanyTexts(store);
  const companies = new Map<string, { name: string; postings: number; titles: Set<string> }>();
  let counts: RunCounts = { received: 0, new: 0, known: 0, added: 0, dropped: 0, over_limit: 0, skipped: 0 };
  /** The vacancies this run has counted: several postings of one are counted once. */
  const counted = new Set<string>();

  // Vacancies the group has already do not count: otherwise a second run over the same postings would never reach new ones.
  let room = filterUse.by_code?.includes("limit") ? filters.limit - countAddedByRun(store, groupId, runId) : Infinity;

  /** `texts` holds the texts of stored vacancies while a page is stored, so that each one is read once. */
  function findId(found: FoundVacancy, incoming: OpeningText, texts: Map<string, OpeningText>): string {
    const { source_id } = found.postings[0]!;
    // A stored posting stays where it is, also when its title or text has changed.
    const owner = findPostingOwner(store, source, source_id);
    if (owner !== null) return owner;
    // The vacancy with this id is looked at too: its postings can all have another title now.
    const candidates = new Set([...findSameName(store, found.company.name, found.title), found.id]);
    const isShared = companyTexts.isShared(found.company.name);
    let best: { id: string; alike: number } | null = null;
    let idIsFree = false;
    for (const id of candidates) {
      let stored = texts.get(id);
      if (!stored) {
        const vacancy = getFoundVacancy(store, id);
        if (!vacancy) {
          idIsFree = true;
          continue;
        }
        texts.set(id, (stored = openingText(vacancy.description)));
      }
      const alike = sameOpening(incoming, stored, isShared);
      if (alike > (best?.alike ?? 0)) best = { id, alike };
    }
    if (best) return best.id;
    return idIsFree ? found.id : foundVacancyId(found.company.name, found.title, JSON.stringify([source, source_id]));
  }

  /** Stores one posting. `step` is what the page changes; it becomes the state of the intake when the page is stored. */
  function save({ found, text }: PreparedPage["accepted"][number], texts: Map<string, OpeningText>, step: { counts: RunCounts; room: number; counted: Set<string> }): void {
    const id = findId(found, text, texts);
    if (step.room <= 0 && !isInGroup(store, groupId, id)) {
      step.counts.over_limit++;
      return;
    }
    const { saved, added } = saveFoundToGroup(store, groupId, [{ ...found, id }], runId);
    step.room -= added.length;
    const { status, vacancy } = saved[0]!;
    texts.delete(id);
    if (vacancy.description === found.description) texts.set(id, text);
    if (counted.has(id) || step.counted.has(id)) return;
    step.counted.add(id);
    // A continued run finds what it stored before it was interrupted: that is still new, when this source stored it.
    const isNew = status === "new" || (Date.parse(vacancy.first_seen_at) >= Date.parse(startedAt) && vacancy.postings[0]!.source === source);
    step.counts[isNew ? "new" : "known"]++;
    if (isAddedByRun(store, groupId, id, runId)) step.counts.added++;
  }

  function countCompany({ company, title }: CollectedPosting): void {
    const key = companyKey(company.name);
    const known = companies.get(key) ?? { name: company.name, postings: 0, titles: new Set() };
    known.postings++;
    known.titles.add(vacancyKey(company.name, title));
    companies.set(key, known);
  }

  const intake: Intake = {
    prepare(page, { now = new Date() } = {}) {
      const prepared: PreparedPage = { accepted: [], received: page.postings.length + page.skipped, dropped: 0, unreadable: page.skipped, skipped: [] };
      companyTexts.see(page);
      for (const raw of page.postings) {
        const posting = cleanPosting(raw);
        // Before the filters: a posting without a title would count as one with the wrong title.
        const missing = (["source_id", "title"] as const).filter((key) => !posting[key]);
        if (missing.length > 0) {
          prepared.skipped.push({ source_id: posting.source_id, reason: `has no ${missing.join(" and no ")}` });
          continue;
        }
        countCompany(posting);
        if (dropReason(posting) !== null) {
          prepared.dropped++;
          continue;
        }
        try {
          const found = toFoundVacancy(source, posting, now.toISOString());
          if (findPostingOwner(store, source, posting.source_id) === null) companyTexts.learn(found);
          prepared.accepted.push({ found, text: openingText(found.description) });
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          prepared.skipped.push({ source_id: posting.source_id, reason: error.violations.join("; ").slice(0, 500) });
        }
      }
      return prepared;
    },

    store({ accepted, received, dropped, unreadable, skipped }, alongside = () => {}) {
      const next = { ...counts, received: counts.received + received, dropped: counts.dropped + dropped, skipped: counts.skipped + unreadable + skipped.length };
      const step = { counts: next, room, counted: new Set<string>() };
      // Finding the vacancy of a posting and storing it is one step: another run may store the same vacancy meanwhile.
      storeTogether(store, () => {
        const texts = new Map<string, OpeningText>();
        for (const posting of accepted) save(posting, texts, step);
        alongside(next);
      });
      ({ counts, room } = step);
      for (const id of step.counted) counted.add(id);
      return { counts: { ...counts }, skipped };
    },

    add: (page, options) => intake.store(intake.prepare(page, options)),

    crowdingCompany() {
      const largest = [...companies.values()].filter(({ titles }) => titles.size >= CROWDING_TITLES).sort((a, b) => b.postings - a.postings)[0];
      if (!largest || largest.postings < counts.received * CROWDING_SHARE) return null;
      return { name: largest.name, postings: largest.postings, of: counts.received };
    },
  };
  return intake;
}
