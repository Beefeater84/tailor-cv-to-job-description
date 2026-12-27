// How the names of vacancies are compared: a company and a title, without what only says where one opening is published.
import { isCountryName } from "../collect/countries.ts";
import { companyKey, words } from "./words.ts";

const GENDER_MARKS = new Set("m w f d x h v k n i nb div".split(" "));

const WORK_FORMATS = new Set(["remote", "hybrid", "onsite", "on site", "in office", "home office", "fully remote", "100 remote", "remote first", "remote only"]);

/** Words between places: "Remote in Germany or Spain". */
const LINKS = new Set(["in", "or", "within", "from", "based", "only"]);

/** Whether the text names countries, larger regions and work formats, and nothing else. A city is not enough: it can be the name of a team. */
function namesPlaces(text: string): boolean {
  // Only in capital letters: "us" is a word.
  const parts = words(text.replace(/(?<![\p{L}\p{N}])U\.?S\.?(?:A\.?)?(?![\p{L}\p{N}])/gu, "USA")).filter((word) => word !== "and" && word !== "the");
  let isNamed = false;
  for (let i = 0; i < parts.length; ) {
    let length = parts.length - i;
    const name = (): string => parts.slice(i, i + length).join(" ");
    while (length > 0 && !WORK_FORMATS.has(name()) && !isCountryName(name())) length--;
    if (length > 0) isNamed = true;
    else if (!LINKS.has(parts[i]!)) return false;
    i += Math.max(1, length);
  }
  return isNamed;
}

function isGenderMark(text: string): boolean {
  const parts = words(text);
  return (parts.length >= 2 && parts.every((word) => GENDER_MARKS.has(word))) || /^all genders?$/.test(parts.join(" "));
}

/** The last part of a title, in brackets or after a separator, and what is before it. */
function lastPart(title: string): { before: string; part: string } | null {
  if (/[)\]]$/.test(title)) {
    const start = Math.max(title.lastIndexOf("("), title.lastIndexOf("["));
    return start < 0 ? null : { before: title.slice(0, start), part: title.slice(start + 1, -1) };
  }
  const separator = [...title.matchAll(/[|,;:/\u2022\u00b7\u2013\u2014]|\s-+\s/g)].at(-1);
  return separator ? { before: title.slice(0, separator.index), part: title.slice(separator.index + separator[0].length) } : null;
}

/** "AI Engineer, Search | Germany | Remote" is "AI Engineer, Search": companies publish one opening once for each country. */
function withoutPlaces(title: string): string {
  let rest = title.trim();
  for (;;) {
    const last = lastPart(rest);
    if (!last || words(last.before).length === 0) return rest;
    if (words(last.part).length > 0 && !namesPlaces(last.part) && !isGenderMark(last.part)) return rest;
    rest = last.before.trim();
  }
}

/** The words of a title without a mark such as "(m/w/d)" or "(all genders)", and without countries and work formats at its end. */
export function titleKey(title: string): string {
  const parts = words(withoutPlaces(title));
  const kept: string[] = [];
  for (let i = 0; i < parts.length; ) {
    let end = i;
    while (end < parts.length && GENDER_MARKS.has(parts[end]!)) end++;
    if (end - i >= 2) i = end;
    else if (parts[i] === "all" && /^genders?$/.test(parts[i + 1] ?? "")) i += 2;
    else kept.push(parts[i++]!);
  }
  return kept.length > 0 ? kept.join(" ") : title.trim().toLowerCase();
}

/** The same for every way to write one company and title. Two openings can still share it: their texts tell. */
export function vacancyKey(company: string, title: string): string {
  return JSON.stringify([companyKey(company), titleKey(title)]);
}
