// Looks for quotes and terms in the text of a vacancy.
import type { Vacancy } from "./types.ts";

/** Runs of whitespace (including line breaks and no-break spaces) become one space. */
export function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Whether `text` has the quote word for word; only whitespace may differ. */
export function hasQuote(text: string, quote: string): boolean {
  const wanted = normalizeSpace(quote);
  return wanted !== "" && normalizeSpace(text).includes(wanted);
}

/** The texts of a vacancy an analysis can quote. */
export function vacancyTexts(vacancy: Vacancy): string[] {
  return [vacancy.title, vacancy.company, vacancy.company_description, vacancy.description, ...(vacancy.tags ?? [])].filter(
    (text) => text !== null,
  );
}

/** The text without Markdown marks, escapes and link targets, in one Unicode form. For keywords only, never for quotes. */
function plain(text: string): string {
  return normalizeSpace(
    text
      .normalize("NFC")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\\([!-/:-@[-`{-~])/g, "$1")
      .replace(/[*_`~]/g, ""),
  );
}

/** Whether `text` has the term as whole words; letter case, whitespace and Markdown marks may differ. */
export function hasTerm(text: string, term: string): boolean {
  const wanted = plain(term);
  if (wanted === "") return false;
  const pattern = wanted.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "iu").test(plain(text));
}
