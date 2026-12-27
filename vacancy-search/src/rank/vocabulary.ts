// The skills code can recognise: the vocabulary of the repository, `skills.json`, and the names that the profile and the
// tags of the sources add to it for one ranking.
import { fold } from "../contract/index.ts";
import data from "./skills.json" with { type: "json" };

interface SkillEntry {
  name: string;
  other_names?: string[];
  /** Of the names: those that count only in this writing. "AI" is a skill, and "ai" is a word of French. */
  exact?: string[];
  /** Of the names: ordinary words. They count only in this writing and where the text around them speaks of a skill. */
  ordinary?: string[];
  /** Of the names: those that count only as a tag or as a skill of the profile, never in a text. */
  tag_only?: string[];
  /** The ordinary name is also a season: "in Spring" is not enough. */
  season?: boolean;
  /** Asked for nearly everywhere: it says little about the fit. */
  general?: boolean;
}

export interface Token {
  /** As it is written. */
  raw: string;
  /** For comparing. */
  key: string;
  start: number;
  end: number;
}

const foldedWords = new Map<string, string>();

function keyOf(raw: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(raw)) return raw.toLowerCase();
  const known = foldedWords.get(raw);
  if (known !== undefined) return known;
  const key = fold(raw);
  // The words of a language are few; a program that runs for weeks must not collect all it has ever read.
  if (foldedWords.size > 50_000) foldedWords.clear();
  foldedWords.set(raw, key);
  return key;
}

/** The words of a text with their places. "C++", "C#", "F#" and ".NET" are words of their own. */
export function tokensOf(text: string): Token[] {
  return [...text.matchAll(/(?<![\p{L}\p{N}])\.net(?![\p{L}\p{N}])|[\p{L}\p{M}\p{N}]+(?:\+\+|#(?![\p{L}\p{N}]))?/giu)].map(({ 0: raw, index }) => ({
    raw,
    key: keyOf(raw),
    start: index,
    end: index + raw.length,
  }));
}

/** The same for every way to write a name. */
const nameKey = (name: string): string => tokensOf(name).map(({ key }) => key).join(" ");

/** Where the name of a skill comes from: a name of a tag can say something other than the same words in a text. */
export type SkillOrigin = "vocabulary" | "profile" | "tag";

export interface KnownSkill {
  name: string;
  origin: SkillOrigin;
  general: boolean;
  season: boolean;
}

export interface Phrase {
  keys: string[];
  raw: string[];
  /** Null for words that look like a skill and are none: "Series C". */
  skill: KnownSkill | null;
  use: "any" | "exact" | "ordinary" | "tag_only";
}

export interface Vocabulary {
  /** The phrases by their first word, the longest first. */
  phrases: Map<string, Phrase[]>;
  /** By the whole name, for a tag and for a skill of the profile. */
  byName: Map<string, KnownSkill>;
}

function addPhrase({ phrases }: Vocabulary, phrase: Phrase): void {
  const [first] = phrase.keys;
  if (first === undefined) return;
  const same = phrases.get(first) ?? [];
  same.push(phrase);
  same.sort((a, b) => b.keys.length - a.keys.length);
  phrases.set(first, same);
}

function addName(vocabulary: Vocabulary, name: string, skill: KnownSkill, use: Phrase["use"]): void {
  const tokens = tokensOf(name);
  const keys = tokens.map(({ key }) => key);
  const phrase = { keys, raw: tokens.map(({ raw }) => raw), skill, use };
  addPhrase(vocabulary, phrase);
  if (!vocabulary.byName.has(keys.join(" "))) vocabulary.byName.set(keys.join(" "), skill);
  const last = keys.at(-1) ?? "";
  // "LLMs", "vector databases"
  if (use !== "any" || !/^[a-z]{2,}[a-rt-z]$/.test(last)) return;
  const plural = [...keys.slice(0, -1), `${last}s`];
  addPhrase(vocabulary, { ...phrase, keys: plural });
  if (!vocabulary.byName.has(plural.join(" "))) vocabulary.byName.set(plural.join(" "), skill);
}

export const SKILL_ENTRIES: readonly SkillEntry[] = data.skills;

const GENERIC_TAGS = new Set(data.generic_tags.map(nameKey));

/** Whether a tag names what every vacancy asks for, such as "Communication". */
export const isGenericTag = (tag: string): boolean => GENERIC_TAGS.has(nameKey(tag));

function repositoryVocabulary(): Vocabulary {
  const vocabulary: Vocabulary = { phrases: new Map(), byName: new Map() };
  for (const { name, other_names = [], exact = [], ordinary = [], tag_only = [], season = false, general = false } of SKILL_ENTRIES) {
    const skill: KnownSkill = { name, origin: "vocabulary", general, season };
    for (const each of [name, ...other_names]) {
      addName(vocabulary, each, skill, tag_only.includes(each) ? "tag_only" : ordinary.includes(each) ? "ordinary" : exact.includes(each) ? "exact" : "any");
    }
  }
  for (const words of data.not_skills) addPhrase(vocabulary, { keys: nameKey(words).split(" "), raw: [], skill: null, use: "any" });
  return vocabulary;
}

const REPOSITORY = repositoryVocabulary();

/** A copy that `addSkill` may extend. */
export function newVocabulary(): Vocabulary {
  return { phrases: new Map([...REPOSITORY.phrases].map(([first, same]) => [first, [...same]])), byName: new Map(REPOSITORY.byName) };
}

/** A longer tag is a sentence, not a name. */
const LONGEST_NAME = 6;

/**
 * Adds a skill the vocabulary does not have, or gives the known one with this name. Null when the text is no name.
 * One plain word can mean anything in a text, so it counts there only like an ordinary word.
 */
export function addSkill(vocabulary: Vocabulary, text: string, origin: SkillOrigin): KnownSkill | null {
  const name = text.replace(/\s+/g, " ").trim();
  const tokens = tokensOf(name);
  if (tokens.length === 0 || tokens.length > LONGEST_NAME) return null;
  const known = vocabulary.byName.get(nameKey(name));
  if (known) return known;
  const skill: KnownSkill = { name, origin, general: isGenericTag(name), season: false };
  const isDistinctive = tokens.length > 1 || (name.length > 2 && /.[\p{Lu}\d]/u.test(name));
  addName(vocabulary, name, skill, isDistinctive ? "any" : "ordinary");
  return skill;
}

/** The skill with this name, in any case. */
export const findSkill = (vocabulary: Vocabulary, name: string): KnownSkill | null => vocabulary.byName.get(nameKey(name)) ?? null;
