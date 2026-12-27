// The language of a vacancy text, for the ones whose source does not say it. A few languages by their most used words.
import { words } from "../../../vacancy-search/src/contract/index.ts";

/** Without accents, as `words` gives them. */
const COMMON = Object.entries({
  en: "the and you with our are will your of to we is",
  de: "und die der wir mit fur sie das ist ein eine auf den",
  fr: "les des et vous nous une pour dans est avec votre le",
  es: "el los las y una por del con tu en que para",
  pt: "os as e uma em com nao voce dos da do que para",
  it: "il che e per di una della con sono nel gli",
  nl: "het een van je met voor wij zijn de en bij",
  pl: "i w z na do oraz sie nie jest dla",
}).map(([code, list]) => [code, new Set(list.split(" "))] as const);

const ENOUGH_WORDS = 20;
const ENOUGH_SHARE = 0.1;
/** So far ahead of the next one it has to be: Spanish and Portuguese share many words. */
const LEAD = 1.4;

/** The ISO 639-1 code, or null when the text is short, mixed or in another language. */
export function languageOf(text: string): string | null {
  const all = words(text.slice(0, 20_000));
  if (all.length < ENOUGH_WORDS) return null;
  const [first, second] = COMMON.map(([code, common]) => ({ code, share: all.filter((word) => common.has(word)).length / all.length })).sort((a, b) => b.share - a.share);
  return first!.share >= ENOUGH_SHARE && first!.share >= second!.share * LEAD ? first!.code : null;
}
