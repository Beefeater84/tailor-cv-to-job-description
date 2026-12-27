// The file of a vacancy that a model reads, and the quotes it takes from it.
import { hasQuote, hasTerm, normalizeSpace } from "../../../tailor-cv/src/contract/index.ts";

/** Between the facts and the text. The facts have one line each, so the first one is ours. */
const RULE = "\n---\n";

export const line = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Facts without a value are left out. */
export function vacancyFile(facts: [name: string, value: string | null][], text: string): string {
  return `${facts.flatMap(([name, value]) => (value ? [`${name}: ${line(value)}`] : [])).join("\n")}${RULE}${text.trim()}\n`;
}

/** The text of a file from `vacancyFile`, without the facts. */
export const textOf = (file: string): string => file.slice(file.indexOf(RULE) + RULE.length);

/** A vacancy with the texts that can be quoted, each on its own. */
export interface Quotable {
  /** The file without ".md". */
  name: string;
  /** The title, the places and the text. */
  quotable: string[];
}

/** A letter or digit of a script that puts spaces between words. */
const LETTER = /(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}]/u;
/** With fewer letters and digits a quote can stand anywhere, such as "in" or "the". */
const ENOUGH_LETTERS = 5;

function isWholeWords(text: string, quote: string): boolean {
  const [all, part] = [normalizeSpace(text), normalizeSpace(quote)];
  const isCut = (inside: string, outside: string): boolean => LETTER.test(inside) && LETTER.test(outside);
  for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) {
    if (!isCut(part[0]!, all[at - 1] ?? "") && !isCut(part.at(-1)!, all[at + part.length] ?? "")) return true;
  }
  return false;
}

/** Why a quote is not accepted, or null. `label`: what the quote is for, such as a requirement. */
export function wrongQuote(quote: string, label: string, { name, quotable }: Quotable): string | null {
  const texts = quotable.filter((text) => hasQuote(text, quote));
  if (texts.length === 0) return `is not word for word in the title, a place or the text of ${name}`;
  if (!texts.some((text) => isWholeWords(text, quote))) return "is cut in the middle of a word: quote whole words";
  const isWhole = texts.some((text) => normalizeSpace(text) === normalizeSpace(quote));
  const letters = [...quote].filter((sign) => LETTER.test(sign)).length;
  const hasOtherScript = [...quote].some((sign) => /\p{L}/u.test(sign) && !LETTER.test(sign));
  return isWhole || hasOtherScript || letters >= ENOUGH_LETTERS || hasTerm(label, quote) ? null : `is too short to show "${label}": quote the passage that says it`;
}
