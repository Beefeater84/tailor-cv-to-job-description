// The skills a vacancy asks for, found in its title, its text and its tags. A wrong skill does more harm than a missed
// one, so a name that is also an ordinary word needs a sign that a skill is meant.
import { companyKey, words } from "../contract/index.ts";
import type { CandidateSkill, FoundVacancy } from "../contract/index.ts";
import { addSkill, findSkill, isGenericTag, tokensOf } from "./vocabulary.ts";
import type { KnownSkill, Phrase, Token, Vocabulary } from "./vocabulary.ts";

/** The most telling place that names the skill. */
export type NamedIn = "title" | "text" | "tags";

export interface AskedSkill {
  skill: KnownSkill;
  named_in: NamedIn;
}

interface Hit {
  phrase: Phrase;
  start: number;
  end: number;
  /** Written exactly as the name is. */
  isExact: boolean;
}

/** The text without Markdown marks, escapes and addresses: "https://go.dev" asks for nothing. */
function plain(text: string): string {
  return text
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/\]\([^)\s]*\)/g, "]")
    .replace(/\b(?:https?:\/\/|www\.)\S+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/giu, " ")
    .replace(/[*`~]/g, "");
}

/** Between two words of one name: a space, a line break of a wrapped text, or a sign as in "CI/CD" and "Node.js". */
const INSIDE_NAME = /^(?:[^\S\n]*\n?[^\S\n]*|[^\S\n]?[-\u2010-\u2015/&'\u2019][^\S\n]?|\.)$/;

/** Between two entries of a list in one line. An item with a bullet can be a sentence: "- Excel in a fast team". */
const LIST_GAP = /^(?:[^\S\n]+v?\d{1,2}(?:\.\d+)*\+?)?\)?[^\S\n]*(?:[,;|/\u00b7\u2022+&(]|(?=\s?(?:and|or|und|oder|et|ou|y|e|o|i|lub)\s))\s*(?:(?:and\/or|and|or|und|oder|et|ou|y|e|o|i|lub)\s+)?\(?$/i;

/** Part of an address or of a file name: "acorn.ai", "react.dev". "experience.Python" only lacks a space. */
function isInAddress(text: string, first: Token, last: Token): boolean {
  if (/[\p{L}\p{N}][.@_]$/u.test(text.slice(Math.max(0, first.start - 2), first.start)) && !/^\p{Lu}\p{Ll}/u.test(first.raw)) return true;
  return /^(?:[.@]\p{Ll}|_)/u.test(text.slice(last.end, last.end + 2));
}

function phraseAt(text: string, tokens: Token[], i: number, { phrases }: Vocabulary): Phrase | null {
  for (const phrase of phrases.get(tokens[i]!.key) ?? []) {
    const { keys, use } = phrase;
    if (use === "tag_only") continue;
    let fits = i + keys.length <= tokens.length;
    for (let n = 1; fits && n < keys.length; n++) {
      fits = tokens[i + n]!.key === keys[n] && INSIDE_NAME.test(text.slice(tokens[i + n - 1]!.end, tokens[i + n]!.start));
    }
    if (fits && use === "exact") fits = phrase.raw.every((raw, n) => tokens[i + n]!.raw === raw);
    if (fits) return phrase;
  }
  return null;
}

/** Every name in the text, also those that turn out to be ordinary words. Of several at one word, the longest. */
function hitsIn(text: string, vocabulary: Vocabulary): Hit[] {
  const tokens = tokensOf(text);
  const hits: Hit[] = [];
  for (let i = 0; i < tokens.length; ) {
    const phrase = phraseAt(text, tokens, i, vocabulary);
    const last = phrase && tokens[i + phrase.keys.length - 1]!;
    if (phrase && last && !isInAddress(text, tokens[i]!, last)) {
      const isExact = phrase.raw.every((raw, n) => tokens[i + n]!.raw === raw);
      hits.push({ phrase, start: tokens[i]!.start, end: last.end, isExact });
      i += phrase.keys.length;
    } else i++;
  }
  return hits;
}

const CUE_WORDS =
  "with|using|use|uses|used|like|via|on|know|knows|learn|learning|write|writes|writing|modern|idiomatic|advanced|core|strong|solid|proficient|including|include|such as|e\\.g\\.|eg|" +
  "(?:experience|knowledge|command|understanding|mastery|years|expertise|proficiency|background|fluency|basics) (?:of|in|with)|written in|mit|avec|con|com";
const CUE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${CUE_WORDS}|(?:tech(?:nology|nologies)?|stack|languages?|frameworks?|tools|skills|backend|frontend)\\s*:)\\s*$`, "iu");
const CUE_NOT_SEASON = /(?<![\p{L}\p{N}])(?:in|for)\s*$/iu;

const NEXT_WORD =
  /^(?:\s+|-)(?:developers?|engineers?|programmers?|programming|language|code|codebases?|microservices?|back-?end|front-?end|frameworks?|ecosystem|stack|SDKs?|APIs?|components?|hooks|librar(?:y|ies)|runtime|packages?|expertise|proficiency|Entwickler(?:in)?)(?![\p{L}\p{N}])|^-(?:based|powered|native|first|heavy|focused)(?![\p{L}\p{N}])/iu;
/** Of other names these are ordinary words too: "Express services", "Spring applications". */
const NEXT_WORD_OF_LANGUAGE = /^\s+(?:services?|applications?|apps?|development|experience|skills|knowledge|projects?|modules?)(?![\p{L}\p{N}])/iu;
const LANGUAGES = new Set(["Go", "Rust", "React", "C", "R", "Node.js"]);
/** "Go 1.22", "React 18+", and not "React 5 days a week" or "Section C 4". */
const VERSION = /^\s+v?\d{1,2}(?:\.\d+)*\+?(?=\s*(?:$|[\n,;:.()|/&]|(?:and|or|with)\s))/iu;

/** The name stands alone between separators: "Engineer (Rust)", or an item of a list with nothing but "Go (3+ years)". */
function standsAlone(text: string, { start, end }: Hit, isTitle: boolean): boolean {
  const before = text.slice(Math.max(0, start - 6), start);
  const after = text.slice(end, end + 4);
  // One letter: "(C) 2026", "Part A - C".
  if (end - start === 1) return !isTitle && /(?:^|\n)\s*[-\u2022+]\s+$/.test(before) && /^\s*(?:\n|$)/.test(after);
  if (isTitle) return /(?:^|[,(|/\u2013\u2014:[]|\s-)\s*$/.test(before) && /^\s*(?:$|[,)|/\u2013\u2014:\]]|-\s)/.test(after);
  return (/(?:^|\n)\s*(?:[-\u2022+]|\d+\.)\s+$/.test(before) && /^\s*(?:\n|$|[(,;:|/])/.test(after)) || (/[([]\s*$/.test(before) && /^\s*[)\]]/.test(after));
}

function isListed(text: string, hits: Hit[], i: number): boolean {
  const hit = hits[i]!;
  const isLinked = (first: Hit | undefined, second: Hit | undefined): boolean => first !== undefined && second !== undefined && LIST_GAP.test(text.slice(first.end, second.start));
  const counts = (other: Hit | undefined): boolean => Boolean(other?.phrase.skill) && (other!.phrase.use !== "ordinary" || (hit.isExact && other!.isExact));
  const before = counts(hits[i - 1]) && isLinked(hits[i - 1], hit);
  const after = counts(hits[i + 1]) && isLinked(hit, hits[i + 1]);
  // "python, go, sql" is a list; "we use Docker, go to meetings" is not.
  return hit.isExact ? before || after : before && after;
}

function isMeant(text: string, hits: Hit[], i: number, isTitle: boolean): boolean {
  const hit = hits[i]!;
  const { use, skill } = hit.phrase;
  if (skill === null) return false;
  if (use !== "ordinary") return true;
  const before = text.slice(Math.max(0, hit.start - 40), hit.start);
  const after = text.slice(hit.end, hit.end + 24);
  if (/[\p{L}\p{N}][-\u2019']$/u.test(before) && !/\bnon-$/i.test(before)) return false;
  // "Spring 2026", "R 5"
  if (/^\s+(?:19|20)\d\d(?!\d)/.test(after)) return false;
  if (/^-\p{L}/u.test(after) && !NEXT_WORD.test(after)) return false;
  if (isListed(text, hits, i)) return true;
  if (!hit.isExact) return false;
  if (hit.end - hit.start > 1 && !skill.season && VERSION.test(after)) return true;
  if (NEXT_WORD.test(after) || (LANGUAGES.has(skill.name) && NEXT_WORD_OF_LANGUAGE.test(after))) return true;
  if (CUE.test(before) || (!skill.season && CUE_NOT_SEASON.test(before))) return true;
  return !skill.season && standsAlone(text, hit, isTitle);
}

const NOT_BEFORE = new RegExp(
  "(?<![\\p{L}\\p{N}])(?:(?:no|not|without|nor|never|neither|cannot|\\p{L}+n['\\u2019]t|instead of|rather than|kein\\p{L}*|ohne|nicht|sans|sin|sem|bez)\\s+" +
    "(?:(?:a|an|any|the|prior|previous|need|needs|needed|require|requires|use|using|want|for|of|with|in|to|do|have|be|know|specific|professional|experience|knowledge|looking)\\s+)*|non-)$",
  "iu",
);
const NOT_AFTER =
  /^\s*(?:(?:experience|knowledge|skills?|background|expertise|programming|kenntnisse|erfahrung|is|are|ist|sind)\s+)*(?:not|nicht|isn['\u2019]t|aren['\u2019]t)\s+(?:\p{L}+ly\s+)?(?:required|needed|necessary|mandatory|used|a must|a requirement|erforderlich|notwendig|nötig)(?![\p{L}\p{N}])(?![^.\n]*(?<!\p{L})(?:but|plus|bonus|advantage|helpful|welcome|aber|vorteil)(?!\p{L}))/iu;

/** For each hit, whether the text says that the skill is not asked for: "no Java or C++", "PHP is not required". */
function negations(text: string, hits: Hit[]): boolean[] {
  const gaps = hits.map(({ end }, i) => (hits[i + 1] ? text.slice(end, hits[i + 1]!.start) : ""));
  const negated = hits.map(({ start, end }) => NOT_BEFORE.test(text.slice(Math.max(0, start - 60), start)) || NOT_AFTER.test(text.slice(end, end + 120)));
  const isJoined = (gap: string): boolean => /^\s*(?:,|\/|,?\s*(?:or|nor|oder))\s*$/i.test(gap);
  hits.forEach(({ start, end }, i) => {
    if (NOT_BEFORE.test(text.slice(Math.max(0, start - 60), start))) {
      // "no Java, PHP or C++" is about all three; "not Java, Go" is not clear, and only the first one is left out.
      let last = i;
      for (let n = i; n < gaps.length - 1 && isJoined(gaps[n]!); n++) if (!/^\s*,\s*$/.test(gaps[n]!)) last = n + 1;
      for (let n = i; n <= last; n++) negated[n] = true;
    }
    if (NOT_AFTER.test(text.slice(end, end + 120))) for (let n = i - 1; n >= 0 && isJoined(gaps[n]!); n--) negated[n] = true;
  });
  return negated;
}

interface Found {
  asked: Set<KnownSkill>;
  /** Only named to say that it is not needed. */
  refused: Set<KnownSkill>;
}

function skillsIn(text: string, vocabulary: Vocabulary, isTitle = false): Found {
  const clean = plain(text);
  const hits = hitsIn(clean, vocabulary);
  const negated = negations(clean, hits);
  const asked = new Set<KnownSkill>();
  const refused = new Set<KnownSkill>();
  hits.forEach((hit, i) => {
    if (isMeant(clean, hits, i, isTitle)) (negated[i] ? refused : asked).add(hit.phrase.skill!);
  });
  for (const skill of asked) refused.delete(skill);
  return { asked, refused };
}

/** What a tag or a skill of the profile names: "React" is React, "Python (FastAPI)" is both. A new name joins the vocabulary. */
export function namedSkills(vocabulary: Vocabulary, text: string, origin: "profile" | "tag"): KnownSkill[] {
  const known = findSkill(vocabulary, text);
  if (known) return [known];
  // Not in tags of other vacancies: what a tag names must not depend on them.
  const inside = [...skillsIn(text, vocabulary, true).asked].filter((skill) => skill.origin !== "tag");
  if (inside.length > 0) return inside;
  const added = addSkill(vocabulary, text, origin);
  return added ? [added] : [];
}

/** The skills of the profile with their state. Of two names for one skill, the better state counts. */
export function candidateSkills(vocabulary: Vocabulary, skills: CandidateSkill[]): Map<KnownSkill, CandidateSkill["state"]> {
  const states = new Map<KnownSkill, CandidateSkill["state"]>();
  for (const { name, state } of skills) {
    for (const skill of namedSkills(vocabulary, name, "profile")) if (states.get(skill) !== "backed") states.set(skill, state);
  }
  return states;
}

export function tagSkills(vocabulary: Vocabulary, { skills }: FoundVacancy): Set<KnownSkill> {
  return new Set((skills ?? []).filter((tag) => !isGenericTag(tag)).flatMap((tag) => namedSkills(vocabulary, tag, "tag")));
}

const AFTER_OWN_NAME = new Set("ai cloud computing data group labs software systems technologies".split(" "));

/** The text of a company names its own product on every line: "At Snowflake, we ...". */
function isOwnName({ name }: KnownSkill, company: string[]): boolean {
  const own = words(name);
  return own.length > 0 && company.length - own.length <= 1 && own.every((word, i) => company[i] === word) && company.slice(own.length).every((word) => AFTER_OWN_NAME.has(word));
}

/** The skills of a vacancy, each once. `tags`: those of its tags, from `tagSkills`. */
export function askedSkills(vocabulary: Vocabulary, vacancy: FoundVacancy, tags: Set<KnownSkill>): AskedSkill[] {
  const title = skillsIn(vacancy.title, vocabulary, true);
  const text = skillsIn(vacancy.description, vocabulary);
  const company = companyKey(vacancy.company.name).split(" ");
  const asked = new Map<KnownSkill, NamedIn>();
  for (const skill of title.asked) asked.set(skill, "title");
  for (const skill of text.asked) if (!asked.has(skill) && (tags.has(skill) || !isOwnName(skill, company))) asked.set(skill, "text");
  for (const skill of tags) if (!asked.has(skill) && !text.refused.has(skill)) asked.set(skill, "tags");
  return [...asked].map(([skill, named_in]) => ({ skill, named_in }));
}
