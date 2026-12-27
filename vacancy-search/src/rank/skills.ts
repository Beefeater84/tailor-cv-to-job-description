// The skills a vacancy asks for, found in its title, its text and its tags. A wrong skill does more harm than a missed
// one, so a name that is also an ordinary word needs a sign that a skill is meant.
import { companyKey } from "../contract/index.ts";
import type { CandidateSkill, FoundVacancy } from "../contract/index.ts";
import { mentionsIn } from "./strength.ts";
import type { Mention, Strength } from "./strength.ts";
import { IMPLIED_BY_ALL, addSkill, findSkill, isGenericName, tokensOf } from "./vocabulary.ts";
import type { KnownSkill, Phrase, Token, Vocabulary } from "./vocabulary.ts";

/** The most telling place that names the skill. */
export type NamedIn = "title" | "text" | "tags";

export interface AskedSkill {
  skill: KnownSkill;
  named_in: NamedIn;
  /** The strongest that any mention gives, but what is called nice to have is that, also when the text names it again. */
  strength: Strength;
  /** Skills of which one is enough instead of this one. */
  alternatives: KnownSkill[];
}

interface Hit {
  phrase: Phrase;
  start: number;
  end: number;
  /** Written exactly as the name is; only an ordinary word can be written in another way. */
  isExact: boolean;
}

/** The text without Markdown marks, escapes and addresses: "https://go.dev" asks for nothing. */
function plain(text: string): string {
  const words = text
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/\]\([^)\s]*\)/g, "]")
    .replace(/[*`~]/g, "");
  const isLinked = /https?:|www\./i.test(words);
  const unlinked = isLinked ? words.replace(/https?:\/\/\S+|(?<![\p{L}\p{N}.])www\.\S+/giu, " ") : words;
  return unlinked.includes("@") ? unlinked.replace(/(?<=^|[\s<([])[^\s@<([]*@[\p{L}\p{N}.-]+/gu, " ") : unlinked;
}

/** Between two words of one name: a space, a line break of a wrapped text, or a sign as in "CI/CD" and "Node.js". */
const INSIDE_NAME = /^(?:[^\S\n]*\n?[^\S\n]*|[^\S\n]?[-\u2010-\u2015/&'\u2019][^\S\n]?|\.)$/;

const isInsideName = (between: string): boolean => between === " " || INSIDE_NAME.test(between);

/** Between two entries of a list in one line. An item with a bullet can be a sentence: "- Excel in a fast team". */
const LIST_GAP = /^(?:[^\S\n]+v?\d{1,2}(?:\.\d+)*\+?)?\)?[^\S\n]*(?:[,;|/\u00b7\u2022+&(]|(?=\s?(?:and|or|und|oder|et|ou|y|e|o|i|lub)\s))\s*(?:(?:and\/or|and|or|und|oder|et|ou|y|e|o|i|lub)\s+)?\(?$/i;

/** Part of an address or of a file name: "acorn.ai", "react.dev". "experience.Python" only lacks a space. */
function isInAddress(text: string, first: Token, last: Token): boolean {
  if (!/[.@_]/.test(text.charAt(first.start - 1) + text.charAt(last.end))) return false;
  if (/[\p{L}\p{N}][.@_]$/u.test(text.slice(Math.max(0, first.start - 2), first.start)) && !/^\p{Lu}\p{Ll}/u.test(first.raw)) return true;
  return /^(?:[.@]\p{Ll}|_)/u.test(text.slice(last.end, last.end + 2));
}

/** The longest name that starts at this word. */
function phraseAt(text: string, tokens: Token[], i: number, { names }: Vocabulary): Phrase | null {
  let longest: Phrase | null = null;
  for (const start of names) {
    let at = start.next.get(tokens[i]!.key);
    for (let n = i; at; n++) {
      if (at.phrases.length > 0 && n - i + 1 > (longest?.keys.length ?? 0)) {
        longest = at.phrases.find(({ use, raw }) => use !== "tag_only" && (use !== "exact" || raw.every((word, k) => tokens[i + k]!.raw === word))) ?? longest;
      }
      const next = tokens[n + 1];
      const wider = next && at.next.get(next.key);
      at = wider && isInsideName(text.slice(tokens[n]!.end, next.start)) ? wider : undefined;
    }
  }
  return longest;
}

/** Every name in the text, also those that turn out to be ordinary words. Of several at one word, the longest. */
function hitsIn(text: string, tokens: Token[], vocabulary: Vocabulary): Hit[] {
  const hits: Hit[] = [];
  const [known, added] = vocabulary.names;
  for (let i = 0; i < tokens.length; ) {
    const { key } = tokens[i]!;
    // Most words start no name.
    if (!known.next.has(key) && !added.next.has(key)) {
      i++;
      continue;
    }
    const phrase = phraseAt(text, tokens, i, vocabulary);
    const last = phrase && tokens[i + phrase.keys.length - 1]!;
    if (phrase && last && !isInAddress(text, tokens[i]!, last)) {
      const isExact = phrase.use !== "ordinary" || phrase.raw.every((raw, n) => tokens[i + n]!.raw === raw);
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

const NO_WORDS = new Set("no not without nor never neither cannot instead rather ohne nicht sans sin sem bez non".split(" "));

/** Whether a word can begin a negation; "t" is the end of "don't". */
const isNoWord = (text: string, { key, start }: Token): boolean =>
  key.length < 10 && (NO_WORDS.has(key) || key.startsWith("kein") || (key === "t" && /['\u2019]/.test(text.charAt(start - 1))));

const BEFORE_LENGTH = 60;
const AFTER_LENGTH = 120;

/** For each hit, whether the text says that the skill is not asked for: "no Java or C++", "PHP is not required". */
function negations(text: string, tokens: Token[], hits: Hit[]): boolean[] {
  const negated = hits.map(() => false);
  // Few skills stand near such a word: the slow patterns are only for them.
  const noWords = tokens.filter((token) => isNoWord(text, token)).map(({ start }) => start);
  if (noWords.length === 0) return negated;
  const gap = (i: number): string => text.slice(hits[i]!.end, hits[i + 1]!.start);
  const isJoined = (between: string): boolean => /^\s*(?:,|\/|,?\s*(?:or|nor|oder))\s*$/i.test(between);
  let nearest = 0;
  hits.forEach(({ start, end }, i) => {
    while (nearest < noWords.length && noWords[nearest]! < start - BEFORE_LENGTH) nearest++;
    let next = nearest;
    while (next < noWords.length && noWords[next]! < end) next++;
    if (next > nearest && NOT_BEFORE.test(text.slice(Math.max(0, start - BEFORE_LENGTH), start))) {
      // "no Java, PHP or C++" is about all three; "not Java, Go" is not clear, and only the first one is left out.
      let last = i;
      for (let n = i; n < hits.length - 1 && isJoined(gap(n)); n++) if (!/^\s*,\s*$/.test(gap(n))) last = n + 1;
      for (let n = i; n <= last; n++) negated[n] = true;
    }
    if (next < noWords.length && noWords[next]! < end + AFTER_LENGTH && NOT_AFTER.test(text.slice(end, end + AFTER_LENGTH))) {
      negated[i] = true;
      for (let n = i - 1; n >= 0 && isJoined(gap(n)); n--) negated[n] = true;
    }
  });
  return negated;
}

type Ask = Pick<AskedSkill, "strength" | "alternatives">;

const PLAIN: Ask = { strength: "mentioned", alternatives: [] };
const RANK: Record<Strength, number> = { must_have: 3, nice_to_have: 2, required: 1, mentioned: 0 };

/** What two mentions of one skill say together. Another skill is enough only when no mention that counts asks for this one alone. */
function together(a: Ask, b: Ask): Ask {
  if (RANK[a.strength] !== RANK[b.strength]) return RANK[a.strength] > RANK[b.strength] ? a : b;
  const isChoice = a.alternatives.length > 0 && b.alternatives.length > 0;
  return { strength: a.strength, alternatives: isChoice ? [...new Set([...a.alternatives, ...b.alternatives])] : [] };
}

interface Found {
  asked: Map<KnownSkill, Ask>;
  /** Only named to say that it is not needed, or in a sentence about the company. */
  refused: Set<KnownSkill>;
}

function skillsIn(text: string, vocabulary: Vocabulary, isTitle = false): Found {
  const clean = plain(text);
  const tokens = tokensOf(clean);
  const hits = hitsIn(clean, tokens, vocabulary);
  const negated = negations(clean, tokens, hits);
  const asked = new Map<KnownSkill, Ask>();
  const refused = new Set<KnownSkill>();
  const meant = hits.filter((_, i) => isMeant(clean, hits, i, isTitle) && (!negated[i] || (refused.add(hits[i]!.phrase.skill!), false)));
  const mentions: Mention[] | null = isTitle ? null : mentionsIn(clean, meant);
  meant.forEach(({ phrase }, i) => {
    const skill = phrase.skill!;
    const mention = mentions?.[i];
    if (mention?.strength === null) {
      refused.add(skill);
      return;
    }
    const ask = mention ? { ...mention, strength: mention.strength!, alternatives: mention.alternatives.map((other) => meant[other]!.phrase.skill!).filter((other) => other !== skill) } : PLAIN;
    const known = asked.get(skill);
    asked.set(skill, known ? together(known, ask) : ask);
  });
  for (const skill of asked.keys()) refused.delete(skill);
  return { asked, refused };
}

/** The known skills that a name of the profile or of a source stands for: "React" is React, "Python (FastAPI)" is both. */
function knownIn(vocabulary: Vocabulary, text: string): KnownSkill[] {
  const known = findSkill(vocabulary, text);
  // Not in tags of other vacancies: what a tag names must not depend on them.
  return known ? [known] : [...skillsIn(text, vocabulary, true).asked.keys()].filter((skill) => skill.origin !== "tag");
}

function addedSkill(vocabulary: Vocabulary, text: string, origin: "profile" | "tag"): KnownSkill[] {
  const added = addSkill(vocabulary, text, origin);
  return added ? [added] : [];
}

/** What the profile says about a skill. */
export interface OwnSkill {
  /** implied: the profile does not name it, but names a narrower skill that surely contains it. */
  state: CandidateSkill["state"] | "implied";
  /** For implied: the skills of the profile it follows from. Null otherwise. */
  through: string[] | null;
  /** For implied: whether one that is backed gives it. */
  isBacked: boolean;
}

/** The skills of the profile with their state, and the broader ones that follow. Of two names for one skill, the better state counts. */
export function candidateSkills(vocabulary: Vocabulary, skills: CandidateSkill[]): Map<KnownSkill, OwnSkill> {
  const own = new Map<KnownSkill, OwnSkill>();
  for (const { name, state } of skills) {
    const known = knownIn(vocabulary, name);
    for (const skill of known.length > 0 ? known : addedSkill(vocabulary, name, "profile")) {
      if (own.get(skill)?.state !== "backed") own.set(skill, { state, through: null, isBacked: state === "backed" });
    }
  }
  const named = [...own].sort(([, a], [, b]) => Number(b.isBacked) - Number(a.isBacked));
  const follow = (skill: KnownSkill, from: OwnSkill): void => {
    for (const broader of skill.implies) {
      // A named one stays as it is, and what follows from it is followed from itself.
      if (own.has(broader)) continue;
      own.set(broader, from);
      follow(broader, from);
    }
  };
  for (const [skill, { isBacked }] of named) follow(skill, { state: "implied", through: [skill.name], isBacked });
  for (const { skill, all } of IMPLIED_BY_ALL) {
    const parts = all.map((part) => ({ part, state: own.get(part) }));
    if (own.has(skill) || parts.some(({ state }) => !state)) continue;
    own.set(skill, {
      state: "implied",
      through: [...new Set(parts.flatMap(({ part, state }) => state!.through ?? [part.name]))],
      isBacked: parts.every(({ state }) => state!.isBacked),
    });
  }
  return own;
}

/** The skills that the tags of a vacancy name. One that is not known joins the vocabulary, unless its words say nothing. */
export function tagSkills(vocabulary: Vocabulary, { skills }: FoundVacancy): Set<KnownSkill> {
  const named = (tag: string): KnownSkill[] => {
    const known = knownIn(vocabulary, tag);
    return known.length > 0 || isGenericName(tag) ? known : addedSkill(vocabulary, tag, "tag");
  };
  return new Set(
    (skills ?? []).flatMap((tag) => {
      let all = vocabulary.tags.get(tag);
      if (!all) vocabulary.tags.set(tag, (all = named(tag)));
      return all;
    }),
  );
}

const AFTER_OWN_NAME = new Set("ai cloud computing data group labs software systems technologies".split(" "));

/** The skill that is the company's own product: its text names it on every line, "At Snowflake, we ...". */
function ownProduct(vocabulary: Vocabulary, companyName: string): KnownSkill | null {
  const company = companyKey(companyName);
  const last = company.lastIndexOf(" ");
  return findSkill(vocabulary, company) ?? (last > 0 && AFTER_OWN_NAME.has(company.slice(last + 1)) ? findSkill(vocabulary, company.slice(0, last)) : null);
}

/** The skills of a vacancy, each once. `tags`: those of its tags, from `tagSkills`. */
export function askedSkills(vocabulary: Vocabulary, vacancy: FoundVacancy, tags: Set<KnownSkill>): AskedSkill[] {
  const title = skillsIn(vacancy.title, vocabulary, true);
  const text = skillsIn(vacancy.description, vocabulary);
  const own = ownProduct(vocabulary, vacancy.company.name);
  const asked = new Map<KnownSkill, NamedIn>();
  for (const skill of title.asked.keys()) asked.set(skill, "title");
  for (const skill of text.asked.keys()) if (!asked.has(skill) && (tags.has(skill) || skill !== own)) asked.set(skill, "text");
  for (const skill of tags) if (!asked.has(skill) && !text.refused.has(skill)) asked.set(skill, "tags");
  return [...asked].map(([skill, named_in]) => ({ skill, named_in, ...(text.asked.get(skill) ?? PLAIN) }));
}
