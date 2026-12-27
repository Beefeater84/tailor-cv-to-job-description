// One record of the actor as a posting. The names, titles and links of recruiters are not even asked for.
import type { PostingLocation, Range, Salary, WorkFormat } from "../../contract/index.ts";
import type { CollectedPosting, RawText } from "../../collect/index.ts";
import { dayOf, idOf, isObject, listOf, numberOf, objectOf, textOf, textsOf } from "../json.ts";
import type { JsonObject } from "../json.ts";
import { ARRANGEMENTS, EXPERIENCE } from "./input.ts";
import { languageCode, seniorityOf } from "./names.ts";

/** The fields of a record that are read here, and the only ones that Apify is asked for. */
export const FIELDS = [
  "linkedin_id",
  "url",
  "title",
  "organization",
  "org_linkedin_website",
  "org_linkedin_size",
  "org_linkedin_industry",
  "org_linkedin_recruitment_agency_derived",
  "description_html",
  "description_text",
  // Not `locations_derived`: it moves cities to other regions.
  "locations_normalized",
  "locations_normalized_structured",
  "locations",
  "ai_job_language",
  "ai_work_arrangement",
  "seniority",
  "ai_experience_level",
  "salary",
  "ai_key_skills",
  "date_posted",
  "date_valid_through",
] as const;

/** "51-200 employees", "10,001+ employees". */
function sizeOf(value: unknown): Range | null {
  const [, min, end] = /^\s*([\d,]+)\s*(\+|[-\u2013]\s*[\d,]+)/.exec(textOf(value) ?? "") ?? [];
  if (!min || !end) return null;
  const number = (digits: string): number => Number(digits.replace(/\D/g, ""));
  return { min: number(min), max: end === "+" ? null : number(end) };
}

function workFormatOf(value: unknown): WorkFormat | null {
  const formats = Object.entries(ARRANGEMENTS) as [WorkFormat, string[]][];
  return formats.find(([, names]) => names.includes(String(value)))?.[0] ?? null;
}

const PERIODS = new Set(["hour", "day", "week", "month", "year"]);

/** The salary the page itself states in its data. What a model of the source read out of the text is not used. */
function salaryOf(value: unknown): Salary | null {
  const { currency, value: amount } = objectOf(value);
  const { minValue, maxValue, value: single, unitText } = objectOf(amount);
  const period = String(unitText).toLowerCase();
  const min = numberOf(minValue) ?? numberOf(single);
  const max = numberOf(maxValue) ?? numberOf(single);
  if (!textOf(currency) || !PERIODS.has(period) || (min === null && max === null)) return null;
  return { min, max, currency: currency as string, period: period as Salary["period"] };
}

function locationsOf(record: JsonObject): PostingLocation[] | null {
  const places = listOf(record.locations_normalized_structured).map(objectOf);
  const texts = textsOf(record.locations_normalized);
  if (texts.length > 0) {
    return texts.map((text, i) => {
      // The two lists have the same places in the same order.
      const place = places.length === texts.length ? places[i]! : {};
      return { text, city: textOf(place.locality), country: textOf(place.country_code) };
    });
  }
  const addresses = listOf(record.locations).map((place) => objectOf(objectOf(place).address));
  const locations = addresses.flatMap(({ addressLocality, addressRegion, addressCountry }) => {
    const text = [addressLocality, addressRegion, addressCountry].flatMap((part) => textOf(part) ?? []).join(", ");
    return text ? [{ text, city: textOf(addressLocality), country: textOf(addressCountry) }] : [];
  });
  return locations.length > 0 ? locations : null;
}

function descriptionOf({ description_html, description_text }: JsonObject): RawText | null {
  const html = textOf(description_html);
  if (html) return { format: "html", value: html };
  const text = textOf(description_text);
  return text ? { format: "text", value: text } : null;
}

/** The posting, or null when the record has no id, URL, title, company or text. */
export function postingOf(record: unknown): CollectedPosting | null {
  if (!isObject(record)) return null;
  const url = textOf(record.url);
  const source_id = idOf(record.linkedin_id);
  const title = textOf(record.title);
  const name = textOf(record.organization);
  const text = descriptionOf(record);
  if (!url || !source_id || !title || !name || !text) return null;
  const agency = record.org_linkedin_recruitment_agency_derived;
  const skills = textsOf(record.ai_key_skills);
  return {
    source_id,
    url,
    title,
    company: {
      name,
      website: textOf(record.org_linkedin_website),
      size: sizeOf(record.org_linkedin_size),
      industry: textOf(record.org_linkedin_industry),
      is_agency: typeof agency === "boolean" ? agency : null,
    },
    text,
    locations: locationsOf(record),
    language: languageCode(textOf(record.ai_job_language) ?? ""),
    work_format: workFormatOf(record.ai_work_arrangement),
    seniority: seniorityOf(textOf(record.seniority) ?? ""),
    years_of_experience: EXPERIENCE[String(record.ai_experience_level)] ?? null,
    salary: salaryOf(record.salary),
    skills: skills.length > 0 ? skills : null,
    published_on: dayOf(record.date_posted),
    expires_on: dayOf(record.date_valid_through),
  };
}
