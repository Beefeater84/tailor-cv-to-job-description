// The skills code can recognise: the vocabulary of the repository, `skills.json`, and the names that the profile and the
// tags of the sources add to it for one ranking.
import { fold } from "../contract/index.ts";
import { languageCode } from "../sources/apify/names.ts";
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
  /** Broader skills that everyone with this one surely has: PostgreSQL gives SQL. Never a neighbour or a narrower one. */
  implies?: string[];
  /** Who has all of these has this one too. */
  implied_by_all?: string[];
}

export interface Token {
  /** As it is written. */
  raw: string;
  /** For comparing. */
  key: string;
  /** Whether a negation can begin with it, or for "t" end: "no", "without", "don't". */
  isNo: boolean;
  start: number;
  end: number;
}

type Word = Pick<Token, "key" | "isNo">;

const NO_WORDS = new Set("no not without nor never neither cannot instead rather ohne nicht sans sin sem bez non t".split(" "));

const knownWords = new Map<string, Word>();

/** A longer one is no word, and not worth keeping. */
const LONGEST_WORD = 40;

function wordOf(raw: string): Word {
  const known = knownWords.get(raw);
  if (known !== undefined) return known;
  // eslint-disable-next-line no-control-regex
  const key = /^[\x00-\x7f]*$/.test(raw) ? raw.toLowerCase() : fold(raw);
  // The words of a language are few; a program that runs for weeks must not collect all it has ever read.
  if (knownWords.size > 50_000) knownWords.clear();
  const word = { key, isNo: NO_WORDS.has(key) || key.startsWith("kein") };
  if (raw.length <= LONGEST_WORD) knownWords.set(raw, word);
  return word;
}

const UNKNOWN = 0;
const IN_WORD = 1;
const BETWEEN = 2;
/** What each character is, found out once: a pattern for letters of all languages is slow on long texts. */
const characters = new Uint8Array(0x10000);

function isInWord(text: string, at: number): boolean {
  if (at < 0 || at >= text.length) return false;
  const code = text.charCodeAt(at);
  if (characters[code] === UNKNOWN) characters[code] = /[\p{L}\p{M}\p{N}]/u.test(String.fromCharCode(code)) ? IN_WORD : BETWEEN;
  return characters[code] === IN_WORD;
}

/** The words of a text with their places. "C++", "C#", "F#" and ".NET" are words of their own. */
export function tokensOf(text: string): Token[] {
  const tokens: Token[] = [];
  for (let start = 0; start < text.length; ) {
    let end = start;
    while (isInWord(text, end)) end++;
    // The point of ".NET", unless a word stands before it: "ASP.NET" has two words.
    const isNet = end === start && text[start] === "." && /^\.net$/i.test(text.slice(start, start + 4)) && !isInWord(text, start + 4) && !isInWord(text, start - 1);
    if (isNet) end += 4;
    if (end === start) {
      start++;
      continue;
    }
    if (text[end] === "+" && text[end + 1] === "+") end += 2;
    else if (text[end] === "#" && !isInWord(text, end + 1)) end++;
    const raw = text.slice(start, end);
    const { key, isNo } = wordOf(raw);
    tokens.push({ raw, key, isNo, start, end });
    start = end;
  }
  return tokens;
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
  implies: KnownSkill[];
  /**
   * Itself, or for a tag the first spelling of the same name: "tide tables" and "Tide Table" are one skill of the market
   * map, and each vacancy keeps the spelling of its own tag, so that it does not depend on the others.
   */
  counted_as: KnownSkill;
}

function newSkill(name: string, origin: SkillOrigin, general: boolean, season = false): KnownSkill {
  const skill: Omit<KnownSkill, "counted_as"> = { name, origin, general, season, implies: [] };
  return Object.assign(skill, { counted_as: skill as KnownSkill });
}

export interface Phrase {
  keys: string[];
  raw: string[];
  /** Null for words that look like a skill and are none: "Series C". */
  skill: KnownSkill | null;
  use: "any" | "exact" | "ordinary" | "tag_only";
}

/** The names by their words: each step is one more word of a name. So a text is read once, however many names there are. */
export interface Names {
  next: Map<string, Names>;
  /** The names that end here. */
  phrases: Phrase[];
}

export interface Vocabulary {
  /** The names of the repository, then the added ones. */
  names: readonly [Names, Names];
  /** By the whole name, for a tag and for a skill of the profile. */
  byName: Map<string, KnownSkill>;
  /** What each tag names, because many vacancies have the same tags. */
  tags: Map<string, KnownSkill[]>;
}

function addPhrase(names: Names, phrase: Phrase): void {
  let at = names;
  for (const key of phrase.keys) {
    let next = at.next.get(key);
    if (!next) at.next.set(key, (next = { next: new Map(), phrases: [] }));
    at = next;
  }
  if (at !== names) at.phrases.push(phrase);
}

/** "database" and "databases". Null when the word has no other number, or it is not clear. */
function otherNumber(word: string): string | null {
  if (/^[a-z]{2,}[a-rt-z]$/.test(word)) return `${word}s`;
  return /^[a-z]{2,}[a-hj-rtv-z]s$/.test(word) ? word.slice(0, -1) : null;
}

function addName(names: Names, byName: Map<string, KnownSkill>, name: string, skill: KnownSkill, use: Phrase["use"]): void {
  const tokens = tokensOf(name);
  const keys = tokens.map(({ key }) => key);
  const phrase = { keys, raw: tokens.map(({ raw }) => raw), skill, use };
  addPhrase(names, phrase);
  if (!byName.has(keys.join(" "))) byName.set(keys.join(" "), skill);
  const other = use === "any" ? otherNumber(keys.at(-1) ?? "") : null;
  if (other === null) return;
  const same = [...keys.slice(0, -1), other];
  addPhrase(names, { ...phrase, keys: same });
  if (!byName.has(same.join(" "))) byName.set(same.join(" "), skill);
}

export const SKILL_ENTRIES: readonly SkillEntry[] = data.skills;

const LINK_WORDS = new Set(["a", "and", "as", "for", "in", "of", "on", "or", "the", "to", "with"]);
const GENERIC_WORDS = new Set(data.generic_words);

function isGenericWord(word: string): boolean {
  return GENERIC_WORDS.has(word) || GENERIC_WORDS.has(word.replace(/s$/, "")) || GENERIC_WORDS.has(word.replace(/ies$/, "y")) || LINK_WORDS.has(word) || /^[abc][12]$/.test(word) || languageCode(word) !== null;
}

/**
 * Whether a name says nothing about a vacancy: it has only words that go with every work, such as "Production Services",
 * or it is about a language, such as "Polish and English Fluency".
 */
export const isGenericName = (name: string): boolean => tokensOf(name).every(({ key }) => isGenericWord(key));

function repositoryVocabulary(): Pick<Vocabulary, "byName"> & { names: Names; byAll: { skill: KnownSkill; all: KnownSkill[] }[] } {
  const names: Names = { next: new Map(), phrases: [] };
  const byName = new Map<string, KnownSkill>();
  const skills = new Map<string, KnownSkill>();
  for (const { name, other_names = [], exact = [], ordinary = [], tag_only = [], season = false, general = false } of SKILL_ENTRIES) {
    const skill = newSkill(name, "vocabulary", general, season);
    skills.set(name, skill);
    for (const each of [name, ...other_names]) {
      addName(names, byName, each, skill, tag_only.includes(each) ? "tag_only" : ordinary.includes(each) ? "ordinary" : exact.includes(each) ? "exact" : "any");
    }
  }
  const byAll = [];
  for (const { name, implies = [], implied_by_all } of SKILL_ENTRIES) {
    skills.get(name)!.implies = implies.map((each) => skills.get(each)!);
    if (implied_by_all) byAll.push({ skill: skills.get(name)!, all: implied_by_all.map((each) => skills.get(each)!) });
  }
  for (const words of data.not_skills) addPhrase(names, { keys: nameKey(words).split(" "), raw: [], skill: null, use: "any" });
  return { names, byName, byAll };
}

const REPOSITORY = repositoryVocabulary();

/** Skills that follow from several others together. */
export const IMPLIED_BY_ALL: readonly { skill: KnownSkill; all: KnownSkill[] }[] = REPOSITORY.byAll;

/** One that `addSkill` may extend: what it adds stays out of the repository's. */
export function newVocabulary(): Vocabulary {
  return { names: [REPOSITORY.names, { next: new Map(), phrases: [] }], byName: new Map(REPOSITORY.byName), tags: new Map() };
}

/** A longer tag is a sentence, not a name. */
const LONGEST_NAME = 6;

/**
 * Adds a skill the vocabulary does not have, or gives the known one with this name; a tag gets one for each spelling. Null when the text is no name.
 * One plain word can mean anything in a text, so it counts there only like an ordinary word.
 */
export function addSkill(vocabulary: Vocabulary, text: string, origin: SkillOrigin): KnownSkill | null {
  const name = text.replace(/\s+/g, " ").trim();
  const tokens = tokensOf(name);
  if (tokens.length === 0 || tokens.length > LONGEST_NAME) return null;
  const known = vocabulary.byName.get(nameKey(name));
  if (known && (origin !== "tag" || known.origin !== "tag" || known.name === name)) return known;
  const skill = newSkill(name, origin, isGenericName(name));
  if (known) skill.counted_as = known.counted_as;
  const isDistinctive = tokens.length > 1 || (name.length > 2 && /.[\p{Lu}\d]/u.test(name));
  addName(vocabulary.names[1], vocabulary.byName, name, skill, isDistinctive ? "any" : "ordinary");
  return skill;
}

/** The skill with this name, in any case. */
export const findSkill = (vocabulary: Vocabulary, name: string): KnownSkill | null => vocabulary.byName.get(nameKey(name)) ?? null;
