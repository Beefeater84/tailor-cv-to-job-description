// The English names the actor uses for countries and languages, and the levels of seniority in the languages of LinkedIn.
import { fold } from "../../contract/index.ts";

const countryNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

/** Names that `Intl` writes in another way than places are usually named. The names of a search are alternatives. */
const OTHER_COUNTRY_NAMES: Record<string, string> = {
  CD: "Democratic Republic of the Congo",
  CG: "Republic of the Congo",
  CI: "Ivory Coast",
  HK: "Hong Kong",
  MM: "Myanmar",
  MO: "Macao",
  PS: "Palestine",
  TR: "Turkey",
};

/** The names to search a country by, or null when the code is not known. */
export function countrySearchNames(code: string): string[] | null {
  const name = countryNames.of(code);
  if (!name) return null;
  const other = OTHER_COUNTRY_NAMES[code];
  return [name.replace(" & ", " and "), ...(other ? [other] : [])];
}

/** "English" for "en"; null when the code is not known. */
export function languageName(code: string): string | null {
  return languageNames.of(code) ?? null;
}

const LANGUAGE_CODES = new Map<string, string>();
const letters = [..."abcdefghijklmnopqrstuvwxyz"];
for (const code of letters.flatMap((first) => letters.map((second) => first + second))) {
  // An old code such as "iw" has the name of the new one.
  const name = Intl.getCanonicalLocales(code)[0] === code ? languageName(code) : null;
  if (name) LANGUAGE_CODES.set(name.toLowerCase(), code);
}

/** "en" for "English"; null when the name is not known. */
export function languageCode(name: string): string | null {
  return LANGUAGE_CODES.get(name.trim().toLowerCase()) ?? null;
}

/**
 * LinkedIn gives the level in the language of the site. Here are the names whose level is sure: they are plain words
 * for it, or the same opening had them on sites in several languages. "Berufserfahren", for example, is not: it is
 * used next to "Management", and its English level is not known.
 */
const LEVELS: Record<string, string> = {
  Internship: "Praktikum, Stage, Prácticas, Estágio",
  "Entry level": "Berufseinstieg, Instapniveau, Nástupní úroveň, Sin experiencia, Basnivå, Nyuddannet, Esperienza minima, Początkujący, Premier emploi",
  Associate: "Algo de responsabilidad",
  "Mid-Senior level":
    "Kadra średniego szczebla, Pleno-sênior, Intermedio, Management, Cadre, Senior medewerker, Střední služební věk, Livello medio-alto, Mellannivå",
  Director: "",
  Executive: "",
};

const SENIORITY = new Map(Object.entries(LEVELS).flatMap(([level, names]) => [level, ...names.split(", ")].filter(Boolean).map((name) => [fold(name), level] as const)));

/** The English name of a level of LinkedIn, or null when it is not sure. */
export function seniorityOf(name: string): string | null {
  return SENIORITY.get(fold(name.trim())) ?? null;
}
