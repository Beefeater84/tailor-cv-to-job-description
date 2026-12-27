// The countries a location of a posting may be in, read from its text.
// Not from `index.ts`: the contracts use this file to compare titles.
import { fold, words } from "../contract/words.ts";
import { CANADIAN_CODES, CITIES, COUNTRY_CODES, COUNTRY_NAMES, PROVINCES, REGIONS, US_STATES } from "./country-data.ts";

type Countries = ReadonlySet<string>;

/** From narrow to wide. A place that follows a narrower one says where that is: "Paris, Texas". */
const RANK = { city: 0, state: 1, country: 2, region: 3 };

interface Place {
  rank: number;
  countries: Countries;
}

/** A longer text is not a location, and is not read. */
const MAX_LENGTH = 1000;

/** "and" and "the" do not tell names apart: "Bosnia & Herzegovina", "The Hague". */
function nameWords(name: string): string[] {
  return words(name).filter((word) => word !== "and" && word !== "the");
}

function split(names: string): string[] {
  return names.split(", ");
}

const PLACES = new Map<string, Place>();
let longestName = 0;

/** The names of countries and larger regions. Some are also a city or a state: "Singapore", "Georgia". */
const COUNTRIES_AND_REGIONS = new Set<string>();

function addPlace(name: string, rank: number, codes: string[]): void {
  const parts = nameWords(name);
  const key = parts.join(" ");
  const known = PLACES.get(key);
  // Georgia is a country and a state: both stay possible, and the lower rank lets a country follow.
  PLACES.set(key, { rank: Math.min(rank, known?.rank ?? rank), countries: new Set([...(known?.countries ?? []), ...codes]) });
  longestName = Math.max(longestName, parts.length);
  if (rank >= RANK.country) COUNTRIES_AND_REGIONS.add(key);
}

/** Whether these words, joined by spaces and without "and" and "the", are the name of a country or of a larger region. */
export function isCountryName(name: string): boolean {
  return COUNTRIES_AND_REGIONS.has(name);
}

/** Two capital letters that are a word of their own, such as the end of "Austin, TX". */
const CODES = new Map<string, Place>();

function addCode(code: string, country: string): void {
  CODES.set(code, { rank: RANK.state, countries: new Set([...(CODES.get(code)?.countries ?? []), country]) });
}

const englishNames = new Intl.DisplayNames(["en"], { type: "region" });
for (const code of COUNTRY_CODES) {
  // "Myanmar (Burma)" and "Congo - Kinshasa" are not written so in a location; `COUNTRY_NAMES` has their other names.
  addPlace(englishNames.of(code) ?? code, RANK.country, [code]);
  addCode(code, code);
}
for (const [code, names] of Object.entries(COUNTRY_NAMES)) for (const name of split(names)) addPlace(name, RANK.country, [code]);
for (const [code, names] of Object.entries(PROVINCES)) for (const name of split(names)) addPlace(name, RANK.state, [code]);
for (const [code, names] of Object.entries(CITIES)) for (const name of split(names)) addPlace(name, RANK.city, [code]);
for (const state of split(US_STATES)) {
  addPlace(state.slice(0, -3), RANK.state, ["US"]);
  addCode(state.slice(-2), "US");
}
for (const code of CANADIAN_CODES.split(" ")) addCode(code, "CA");
for (const [names, codes] of Object.entries(REGIONS)) for (const name of split(names)) addPlace(name, RANK.region, codes.split(" "));
// "NA" is far more often "not available" or "North America" than Namibia.
CODES.delete("NA");

function intersect(a: Countries, b: Countries): Countries {
  return new Set([...a].filter((code) => b.has(code)));
}

/** "US" is a name in capital letters only: "us" is a word. A code must stand between commas, brackets or the ends. */
function codeAt(text: string, start: number, end: number): Place | null {
  const word = text.slice(start, end);
  if (word === "US") return PLACES.get("usa")!;
  if (!/^[A-Z]{2}$/.test(word)) return null;
  const alone = /(?:^|[,(:\u2013\u2014]|\s-)$/.test(text.slice(0, start).trimEnd()) && /^\s*(?:$|[,):\u2013\u2014\d]|-\s)/.test(text.slice(end));
  return alone ? (CODES.get(word) ?? null) : null;
}

/** "Santiago de la Ribera" is not Santiago: the name goes on, and the longer one is not known. */
const NAME_GOES_ON = new Set(["de", "del", "do", "da", "dos", "op"]);

/** The places named in one part of a location, in their order; of several names at one word, the longest. */
function namesIn(text: string): Place[] {
  const tokens = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
    .map(({ 0: word, index }) => ({ word: fold(word), start: index, end: index + word.length }))
    .filter(({ word }) => word !== "and" && word !== "the");
  const places: Place[] = [];
  for (let i = 0; i < tokens.length; ) {
    let place: Place | null = null;
    let length = Math.min(longestName, tokens.length - i);
    for (; length > 0; length--) {
      const name = tokens.slice(i, i + length).map(({ word }) => word);
      place = PLACES.get(name.join(" ")) ?? null;
      if (place) break;
    }
    place ??= codeAt(text, tokens[i]!.start, tokens[i]!.end);
    const next = tokens[i + length];
    // In small letters: "Berlin, DE" is followed by a code.
    if (place?.rank === RANK.city && next && NAME_GOES_ON.has(text.slice(next.start, next.end))) place = null;
    if (place) places.push(place);
    i += Math.max(1, length);
  }
  return places;
}

/** One address: a narrower place chooses between the countries that the wider one leaves open. */
function resolveAddress(address: Place[]): Place {
  return address.reduceRight((wide, narrow, i) => {
    const both = intersect(wide.countries, narrow.countries);
    if (both.size > 0) return { rank: narrow.rank, countries: both };
    // "Paris, Texas" is not in France. "Berlin, Sweden" is a list.
    if (address[i + 1]!.rank === RANK.state) return wide;
    return { rank: narrow.rank, countries: new Set([...wide.countries, ...narrow.countries]) };
  });
}

function countriesInPart(places: Place[]): Set<string> {
  const addresses: Place[][] = [];
  for (const place of places) {
    const address = addresses.at(-1);
    if (address && address.at(-1)!.rank < place.rank) address.push(place);
    else addresses.push([place]);
  }
  const resolved = addresses.map(resolveAddress);
  // "Remote in Europe (Germany)": the region only says where the other place is.
  const narrow = resolved.filter(
    ({ rank, countries }) => rank < RANK.region || !resolved.some((other) => other.rank < RANK.region && intersect(other.countries, countries).size > 0),
  );
  return new Set(narrow.flatMap(({ countries }) => [...countries]));
}

// Two of them are codes of countries too: "ET" is Ethiopia and "PT" is Portugal.
const ZONE = String.raw`(?:(?:[ECMP]|AK|H)[SD]?T|CES?T|EES?T|WES?T|BST|IST|(?:GMT|UTC)(?:\s?[+\u2212-]\s?\d{1,2})?)(?![\p{L}\p{N}])`;
const ZONES = String.raw`${ZONE}(?:\s*(?:[/,&+\u2013-]|or|and|to)\s*${ZONE})*`;
const AFTER_REMOTE = new RegExp(String.raw`(\b(?:[Rr]emote|REMOTE)\b[\s,:(\u2013\u2014-]*)${ZONES}`, "gu");
const IN_BRACKETS = new RegExp(String.raw`\(\s*${ZONES}[^()]*\)`, "gu");

/** A remote job names the hours of the team. They do not say in which country one can work. */
function withoutTimeZones(text: string): string {
  return /\bremote\b/i.test(text) ? text.replace(IN_BRACKETS, " ").replace(AFTER_REMOTE, "$1") : text;
}

export interface NamedPlaces {
  /** ISO 3166-1 alpha-2 codes; at least one. */
  countries: ReadonlySet<string>;
  /** Whether one of the names is a region such as "EMEA". */
  hasRegion: boolean;
}

/** What a text such as "Berlin, Germany", "Remote - EMEA" or "Austin, TX | London" names. Null when no place is recognised. */
export function placesIn(location: string): NamedPlaces | null {
  if (location.length > MAX_LENGTH) return null;
  const text = withoutTimeZones(location.normalize("NFC").replace(/(?<!\p{L})(?:\p{L}\.){2,}/gu, (letters) => letters.replaceAll(".", "")));
  // "Worldwide except the US" would need more than names.
  if (/\b(?:except|excluding|excl|outside|not|non|without)\b/i.test(text)) return null;
  const parts = text.split(/[;|/\u2022\n]/).map(namesIn);
  const countries = new Set(parts.flatMap((places) => [...countriesInPart(places)]));
  return countries.size > 0 ? { countries, hasRegion: parts.flat().some(({ rank }) => rank === RANK.region) } : null;
}

/** The countries that the text of a location can mean, or null when no place is recognised. */
export function countriesIn(location: string): ReadonlySet<string> | null {
  return placesIn(location)?.countries ?? null;
}
