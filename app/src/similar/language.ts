// The language of a vacancy text. The source can be wrong about it, or not say it. A few languages by their most used words.
import { languageKey, words } from "../../../vacancy-search/src/contract/index.ts";

/**
 * Without accents, as `words` gives them. Neighbours share many words, so a word that two of them use is in both lists: only
 * the others tell them apart.
 */
const COMMON = {
  en: "the and you with our are will your of to we is a for in on",
  de: "und die der wir mit fur sie das ist ein eine auf den dich nicht oder zu bei in",
  fr: "les des et vous nous une pour dans est avec votre le sur de la notre par que",
  es: "el los las y una por del con tu en que para de la es se nuestro",
  pt: "os as e uma em com nao voce dos da do que para de no na por se",
  it: "il che e per di una della con sono nel gli la un si lo le i da dei",
  nl: "het een van je met voor wij zijn de en bij in op is dat ons",
  pl: "i w z na do oraz sie nie jest dla lub nad jako przez ktory ktorych o",
  cs: "a v se na pro s z do nebo je jsme vas ktery ktere bude jako u o za nas aby po co",
  sk: "a v sa na pre s z do alebo je sme vas ktory ktore bude ako u o za nas aby po co",
  da: "og i at er til med for en af du vi som pa den det ikke har vores eller os",
  no: "og i a at er til med for en av du vi som pa den det ikke har vart eller oss",
  sv: "och i att ar till med for en av du vi som pa den det inte har vart eller oss",
};
/** Only so that they are not taken for one of the others. */
const NEIGHBOURS = {
  hr: "i u se je na za s od koji koje ili smo su nas da po",
  sl: "in v se je na za z ki ali smo so nas da pri po od",
  ro: "si de la in cu pe pentru este sau care sunt din o un ca sa",
  ca: "i els les amb per una la que del de en el o a al dels nostre",
  hu: "a az es hogy egy vagy nem van is",
};
const LISTS = Object.entries({ ...COMMON, ...NEIGHBOURS }).map(([code, list]) => [code, new Set(list.split(" "))] as const);

const isKnown = (code: string): boolean => Object.hasOwn(COMMON, code);

const ENOUGH_WORDS = 20;
const ENOUGH_SHARE = 0.12;
/** So far ahead of the next one it has to be. */
const LEAD = 1.2;

/** The ISO 639-1 code, or null when the text is short, mixed or in another language, or could be in a neighbouring one. */
export function languageOf(text: string): string | null {
  const all = words(text.slice(0, 20_000));
  if (all.length < ENOUGH_WORDS) return null;
  const [first, second] = LISTS.map(([code, common]) => ({ code, share: all.filter((word) => common.has(word)).length / all.length })).sort((a, b) => b.share - a.share);
  return isKnown(first!.code) && first!.share >= ENOUGH_SHARE && first!.share >= second!.share * LEAD ? first!.code : null;
}

/** The source is right about a language that code does not know, because the text of one can look like another. */
export function betterLanguage(text: string, ofSource: string | null): string | null {
  return ofSource !== null && !isKnown(languageKey(ofSource)) ? ofSource : (languageOf(text) ?? ofSource);
}
