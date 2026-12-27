// The three systems of job boards: where a board is, and how a job of it becomes a posting. None of them needs a key.
import type { FilterName, PostingLocation, Salary, WorkFormat } from "../../contract/index.ts";
import { countriesIn, placesIn } from "../../collect/index.ts";
import type { CollectedPosting, RawText } from "../../collect/index.ts";
import { dayOf, idOf, isObject, listOf, numberOf, objectOf, textOf, textsOf } from "../json.ts";
import type { JsonObject } from "../json.ts";
import type { System } from "./list.ts";

export interface BoardSystem {
  url(board: string): string;
  /** The jobs in an answer; null when the answer has another form. */
  jobsIn(answer: unknown): unknown[] | null;
  /** The posting, or null when the job has no id, URL, title or text. */
  postingOf(job: JsonObject, company: string): CollectedPosting | null;
  /** The filters the system gives data for, besides those that need only a title, a company, a place or a day. */
  knows: readonly FilterName[];
}

/** The parts of a posting that every system has. */
interface Basics {
  id: unknown;
  url: unknown;
  title: unknown;
  text: RawText | null;
}

function posting(company: string, { id, url, title, text }: Basics, known: Partial<CollectedPosting>): CollectedPosting | null {
  // Only the ids of Greenhouse are numbers. All three are unique in the whole system, not only on a board.
  const [source_id, link, name] = [idOf(id), textOf(url), textOf(title)];
  if (!source_id || !link || !name || !text) return null;
  return {
    source_id,
    url: link,
    title: name,
    company: { name: company, website: null, size: null, industry: null, is_agency: null },
    text,
    locations: null,
    language: null,
    work_format: null,
    seniority: null,
    years_of_experience: null,
    salary: null,
    skills: null,
    published_on: null,
    expires_on: null,
    ...known,
  };
}

function html(value: unknown): RawText | null {
  const text = textOf(value);
  return text ? { format: "html", value: text } : null;
}

function plain(value: unknown): RawText | null {
  const text = textOf(value);
  return text ? { format: "text", value: text } : null;
}

/**
 * The country next to a place is of the office. "Remote, EMEA" with an office in Germany is not only in Germany. When
 * the text seems to name another country than the office, either can be meant: a name can be of two places.
 */
function place(text: string, city: unknown, country: unknown): PostingLocation {
  const named = placesIn(text);
  const office = textOf(country);
  if (!named || office === null) return { text, city: textOf(city), country: office };
  const officeCountries = countriesIn(office);
  const isOther = !named.hasRegion && officeCountries !== null && ![...officeCountries].some((code) => named.countries.has(code));
  return { text: isOther ? `${text}, ${office}` : text, city: textOf(city), country: null };
}

const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);

const FORMATS: Record<string, WorkFormat> = { onsite: "on_site", hybrid: "hybrid", remote: "remote" };

function workFormat(value: unknown): WorkFormat | null {
  return FORMATS[String(value).toLowerCase()] ?? null;
}

function salary(min: unknown, max: unknown, currency: unknown, period: string | undefined): Salary | null {
  const range = { min: numberOf(min), max: numberOf(max) };
  if (!textOf(currency) || !period || (range.min === null && range.max === null)) return null;
  return { ...range, currency: currency as string, period: period.toLowerCase() as Salary["period"] };
}

const ashby: BoardSystem = {
  url: (board) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`,
  // A job that is not listed is open only to those who have its link.
  jobsIn: (answer) => (isObject(answer) && Array.isArray(answer.jobs) ? answer.jobs.filter((job) => objectOf(job).isListed !== false) : null),
  knows: ["work_formats"],
  postingOf(job, company) {
    const locations = [job, ...listOf(job.secondaryLocations).map(objectOf)].flatMap(({ location, address }) => {
      const { addressLocality, addressCountry } = objectOf(objectOf(address).postalAddress);
      const text = textOf(location);
      return text ? [place(text, addressLocality, addressCountry)] : [];
    });
    // Several salaries are for several places or levels, and which one is meant is only in the text.
    const salaries = listOf(objectOf(job.compensation).summaryComponents).map(objectOf).filter(({ compensationType }) => compensationType === "Salary");
    const [only] = salaries.length === 1 ? salaries : [];
    const period = /^1 (hour|day|week|month|year)$/i.exec(textOf(only?.interval) ?? "")?.[1];
    return posting(
      company,
      { id: job.id, url: job.jobUrl, title: job.title, text: html(job.descriptionHtml) ?? plain(job.descriptionPlain) },
      {
        locations: orNull(locations),
        work_format: workFormat(job.workplaceType) ?? (job.workplaceType == null && job.isRemote === true ? "remote" : null),
        salary: salary(only?.minValue, only?.maxValue, only?.currencyCode, period),
        published_on: dayOf(job.publishedAt),
      },
    );
  },
};

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" };

/** Greenhouse escapes its HTML once more. In one pass, so that "&amp;lt;" stays a "<" of the text. */
function unescapeHtml(text: string): string {
  return text.replace(/&(lt|gt|quot|#39|amp);/g, (_, name: string) => ENTITIES[name]!);
}

const greenhouse: BoardSystem = {
  url: (board) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`,
  jobsIn: (answer) => (isObject(answer) && Array.isArray(answer.jobs) ? answer.jobs : null),
  knows: ["languages"],
  postingOf(job, company) {
    // One text for all places, such as "Remote-Friendly; Austin, TX". It is not split: a part that names no place would
    // look like a place that is not known, and pass every filter.
    const location = textOf(objectOf(job.location).name);
    return posting(
      company,
      { id: job.id, url: job.absolute_url, title: job.title, text: html(unescapeHtml(textOf(job.content) ?? "")) },
      {
        locations: location ? [place(location, null, null)] : null,
        language: textOf(job.language)?.slice(0, 2).toLowerCase() ?? null,
        published_on: dayOf(job.first_published),
        expires_on: dayOf(job.application_deadline),
      },
    );
  },
};

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Lever keeps the parts of a text apart: an introduction, lists with a title, and the end. */
function leverText(job: JsonObject): RawText | null {
  const lists = listOf(job.lists).map(objectOf).map(({ text, content }) => {
    const items = textOf(content) ?? "";
    return `${textOf(text) ? `<h3>${escapeHtml(text as string)}</h3>` : ""}${/^\s*<li\b/i.test(items) ? `<ul>${items}</ul>` : items}`;
  });
  return html([job.description, ...lists, job.salaryDescription, job.additional].flatMap((part) => textOf(part) ?? []).join("\n")) ?? plain(job.descriptionPlain);
}

const lever: BoardSystem = {
  url: (board) => `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`,
  jobsIn: (answer) => (Array.isArray(answer) ? answer : null),
  knows: ["work_formats"],
  postingOf(job, company) {
    const { location, allLocations } = objectOf(job.categories);
    const all = textsOf(allLocations);
    const places = all.length > 0 ? all : textsOf([location]);
    const { min, max, currency, interval } = objectOf(job.salaryRange);
    const createdAt = numberOf(job.createdAt);
    return posting(
      company,
      { id: job.id, url: job.hostedUrl, title: job.text, text: leverText(job) },
      {
        // The country is of the main place.
        locations: orNull(places.map((text) => place(text, null, text === location ? job.country : null))),
        work_format: workFormat(job.workplaceType),
        salary: salary(min, max, currency, /^per-(hour|day|week|month|year)\b/.exec(textOf(interval) ?? "")?.[1]),
        published_on: createdAt !== null && Math.abs(createdAt) < 8e15 ? new Date(createdAt).toISOString().slice(0, 10) : null,
      },
    );
  },
};

export const BOARD_SYSTEMS: Record<System, BoardSystem> = { ashby, greenhouse, lever };
