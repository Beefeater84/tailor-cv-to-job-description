// The skills a vacancy asks for, found in its title, its text and its tags. A wrong skill does more harm than a missed
// one, so a name that is also an ordinary word needs a sign that a skill is meant.
import { companyKey } from "../contract/index.ts";
import type { CandidateSkill, FoundVacancy } from "../contract/index.ts";
import { mentionsIn } from "./strength.ts";
import type { Choice, Strength } from "./strength.ts";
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

export interface NamedSkills {
  asked: AskedSkill[];
  /** Skills that only the tags of other vacancies name. They count on the market map, and change nothing in the fit. */
  others: KnownSkill[];
}

/** What skills are read from. */
export interface SkillText extends Pick<FoundVacancy, "title" | "description" | "skills"> {
  company: Pick<FoundVacancy["company"], "name">;
}

interface Hit {
  phrase: Phrase;
  start: number;
  end: number;
  /** Written exactly as the name is; only an ordinary word can be written in another way. */
  isExact: boolean;
}

type IsKnown = (skill: KnownSkill) => boolean;

/** The text without Markdown marks, escapes, long runs of spaces and addresses: "https://go.dev" asks for nothing. */
function plain(text: string): string {
  const words = text
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/\]\((?:[^()\s]|\([^()\s]*\))*\)/g, "]")
    .replace(/[*`~]/g, "")
    // No pattern has to walk through long runs of spaces: that takes the square of their length.
    .replace(/[^\S\n]{2,}|[^\S\n ]/g, " ")
    .replace(/\n(?: ?\n)+/g, "\n\n");
  const isLinked = /https?:|www\./i.test(words);
  const unlinked = isLinked ? words.replace(/https?:\/\/\S+|(?<![\p{L}\p{N}.])www\.\S+/giu, " ") : words;
  return unlinked.includes("@") ? unlinked.replace(/(?<=^|[\s<([])[^\s@<([]*@[\p{L}\p{N}.-]+/gu, " ") : unlinked;
}

/** Between two words of one name: a space, a line break of a wrapped text, or a sign as in "CI/CD" and "Node.js". */
const INSIDE_NAME = /^(?:[^\S\n]*\n?[^\S\n]*|[^\S\n]?[-\u2010-\u2015/&'\u2019][^\S\n]?|\.)$/;

const isInsideName = (between: string): boolean => between === " " || (between.length <= 5 && INSIDE_NAME.test(between));

/** Between two entries of a list in one line. An item with a bullet can be a sentence: "- Excel in a fast team". */
const LIST_GAP = /^(?:[^\S\n]+v?\d{1,2}(?:\.\d+)*\+?)?\)?[^\S\n]*(?:[,;|/\u00b7\u2022+&(]|(?=\s?(?:and|or|und|oder|et|ou|y|e|o|i|lub)\s))\s*(?:(?:and\/or|and|or|und|oder|et|ou|y|e|o|i|lub)\s+)?\(?$/i;

/** Longer than any gap in a list, also with a version in it. */
const GAP_LENGTH = 40;
const isListGap = (between: string): boolean => between.length <= GAP_LENGTH && LIST_GAP.test(between);

/** Part of an address or of a file name: "acorn.ai", "react.dev". "experience.Python" only lacks a space. */
function isInAddress(text: string, first: Token, last: Token): boolean {
  if (!/[.@_]/.test(text.charAt(first.start - 1) + text.charAt(last.end))) return false;
  if (/[\p{L}\p{N}][.@_]$/u.test(text.slice(Math.max(0, first.start - 2), first.start)) && !/^\p{Lu}\p{Ll}/u.test(first.raw)) return true;
  return /^(?:[.@]\p{Ll}|_)/u.test(text.slice(last.end, last.end + 2));
}

/** Whether the words from this one on are written as this name has to be. */
function isWritten({ use, raw }: Phrase, tokens: Token[], i: number): boolean {
  return use === "any" || use === "ordinary" || (use === "exact" && raw.every((word, k) => tokens[i + k]!.raw === word));
}

/** The longest name that starts at this word: of the skills that count for this vacancy, and of all when that one is longer. */
function phraseAt(text: string, tokens: Token[], i: number, { names }: Vocabulary, isKnown: IsKnown): { own: Phrase | null; other: Phrase | null } {
  let own: Phrase | null = null;
  let other: Phrase | null = null;
  for (const start of names) {
    let at = start.next.get(tokens[i]!.key);
    for (let n = i; at; n++) {
      for (const phrase of at.phrases) {
        const { skill, keys } = phrase;
        const isOwn = skill === null || skill.origin !== "tag" || isKnown(skill);
        if (keys.length > ((isOwn ? own : other)?.keys.length ?? 0) && isWritten(phrase, tokens, i)) {
          if (isOwn) own = phrase;
          else other = phrase;
        }
      }
      const next = tokens[n + 1];
      const wider = next && at.next.size > 0 ? at.next.get(next.key) : undefined;
      at = wider && isInsideName(text.slice(tokens[n]!.end, next!.start)) ? wider : undefined;
    }
  }
  return { own, other: other && other.keys.length > (own?.keys.length ?? 0) ? other : null };
}

/**
 * Every name in the text, also those that turn out to be ordinary words. Of several at one word, the longest. `others`:
 * names that only the tags of other vacancies have.
 */
function hitsIn(text: string, tokens: Token[], vocabulary: Vocabulary, isKnown: IsKnown): { hits: Hit[]; others: Hit[] } {
  const hits: Hit[] = [];
  const others: Hit[] = [];
  const [known, added] = vocabulary.names;
  const hitOf = (phrase: Phrase, i: number): Hit | null => {
    const last = tokens[i + phrase.keys.length - 1]!;
    if (isInAddress(text, tokens[i]!, last)) return null;
    return { phrase, start: tokens[i]!.start, end: last.end, isExact: phrase.use !== "ordinary" || phrase.raw.every((raw, n) => tokens[i + n]!.raw === raw) };
  };
  for (let i = 0; i < tokens.length; i++) {
    const { key, start } = tokens[i]!;
    // Most words start no name.
    if (!known.next.has(key) && !added.next.has(key)) continue;
    const { own, other } = phraseAt(text, tokens, i, vocabulary, isKnown);
    if (other && start >= (others.at(-1)?.end ?? 0)) {
      const hit = hitOf(other, i);
      if (hit) others.push(hit);
    }
    const hit = own && hitOf(own, i);
    if (!hit) continue;
    hits.push(hit);
    i += own.keys.length - 1;
  }
  return { hits, others };
}

const CUE_WORDS =
  "with|using|use|uses|used|like|via|on|know|knows|learn|learning|write|writes|writing|modern|idiomatic|advanced|core|strong|solid|proficient|including|include|such as|e\\.g\\.|eg|" +
  "(?:experience|knowledge|command|understanding|mastery|years|expertise|proficiency|background|fluency|basics) (?:of|in|with)|written in|mit|avec|con|com";
const CUE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${CUE_WORDS}|(?:tech(?:nology|nologies)?|stack|languages?|frameworks?|tools|skills|backend|frontend)\\s*:)\\s*$`, "iu");
const CUE_NOT_SEASON = /(?<![\p{L}\p{N}])(?:in|for)\s*$/iu;

const NEXT_WORD =
  /^(?:\s+|-)(?:developers?|engineers?|programmers?|programming|language|code|codebases?|microservices?|back-?end|front-?end|frameworks?|ecosystem|stack|SDKs?|APIs?|components?|hooks|librar(?:y|ies)|runtime|packages?|expertise|proficiency|Entwickler(?:in)?|Entwicklung|Kenntnissen?|Erfahrung)(?![\p{L}\p{N}])|^-(?:based|powered|native|first|heavy|focused)(?![\p{L}\p{N}])/iu;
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
  const isLinked = (first: Hit | undefined, second: Hit | undefined): boolean => first !== undefined && second !== undefined && isListGap(text.slice(first.end, second.start));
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
  /^\s*(?:(?:experience|knowledge|skills?|background|expertise|programming|kenntnisse|erfahrung|is|are|ist|sind|wird|werden)\s+)*(?:not|nicht|isn['\u2019]t|aren['\u2019]t)\s+(?:\p{L}+ly\s+)?(?:required|needed|necessary|mandatory|used|a must|a requirement|erforderlich|notwendig|nötig|benötigt|vorausgesetzt|gebraucht)(?![\p{L}\p{N}])(?![^.\n]*(?<!\p{L})(?:but|plus|bonus|advantage|helpful|welcome|aber|vorteil)(?!\p{L}))/iu;

const BEFORE_LENGTH = 60;
const AFTER_LENGTH = 120;

/** Where the words stand that can begin a negation. Few skills stand near one: the slow patterns are only for them. */
function noWordsOf(text: string, tokens: Token[]): number[] {
  const places: number[] = [];
  for (const { isNo, key, start } of tokens) if (isNo && (key !== "t" || /['\u2019]/.test(text.charAt(start - 1)))) places.push(start);
  return places;
}

/** For each hit, whether the text says that the skill is not asked for: "no Java or C++", "PHP is not required". */
function negations(text: string, noWords: number[], hits: Hit[]): boolean[] {
  const negated = hits.map(() => false);
  if (noWords.length === 0) return negated;
  const gap = (i: number): string => (hits[i + 1]!.start - hits[i]!.end > GAP_LENGTH ? "..." : text.slice(hits[i]!.end, hits[i + 1]!.start));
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
    const after = next < noWords.length && noWords[next]! < end + AFTER_LENGTH ? NOT_AFTER.exec(text.slice(end, end + AFTER_LENGTH)) : null;
    if (after) {
      negated[i] = true;
      const isPlural = /\b(?:are|sind|werden)\b/i.test(after[0]);
      for (let n = i - 1; n >= 0 && (isJoined(gap(n)) || (isPlural && /^\s*(?:and|und)\s*$/i.test(gap(n)))); n--) negated[n] = true;
    }
  });
  return negated;
}

type Ask = Pick<AskedSkill, "strength" | "alternatives">;

const PLAIN: Ask = { strength: "mentioned", alternatives: [] };
const RANK: Record<Strength, number> = { must_have: 3, nice_to_have: 2, required: 1, mentioned: 0 };
/** More skills than this are no choice that a person could write. */
const MOST_ALTERNATIVES = 30;

/** What two mentions of one skill say together. Another skill is enough only when no mention that counts asks for this one alone. */
function together(a: Ask, b: Ask): Ask {
  if (RANK[a.strength] !== RANK[b.strength]) return RANK[a.strength] > RANK[b.strength] ? a : b;
  if (a.alternatives.length === 0) return a;
  if (b.alternatives.length === 0 || a.alternatives === b.alternatives) return b;
  return { strength: a.strength, alternatives: [...new Set([...a.alternatives, ...b.alternatives])].slice(0, MOST_ALTERNATIVES) };
}

interface Found {
  asked: Map<KnownSkill, Ask>;
  /** Only named to say that it is not needed. */
  refused: Set<KnownSkill>;
  others: Set<KnownSkill>;
}

/** The names of other vacancies' tags that are meant as a skill here. */
function othersIn(text: string, noWords: number[], hits: Hit[], others: Hit[], isTitle: boolean): Set<KnownSkill> {
  if (others.length === 0) return new Set();
  const all = [...hits, ...others].sort((a, b) => a.start - b.start || b.end - a.end);
  const negated = negations(text, noWords, all);
  const isOther = new Set(others);
  return new Set(all.filter((hit, i) => isOther.has(hit) && !negated[i] && isMeant(text, all, i, isTitle)).map(({ phrase }) => phrase.skill!));
}

/** Whether everyone with the first skill surely has the second. */
const gives = (skill: KnownSkill, broader: KnownSkill): boolean => skill.implies.some((each) => each === broader || gives(each, broader));

/** "Python/FastAPI": a framework is no other way to know its language. "AI/ML" stays a choice. */
const isStack = (skills: KnownSkill[]): boolean => skills.some((skill) => skills.some((other) => !other.general && gives(skill, other)));

/** The skills of each choice, listed once for all its mentions: one text can have thousands of them. */
function choicesOf(hits: Hit[]): (choice: Choice | null) => KnownSkill[] {
  const lists = new Map<Choice, KnownSkill[]>();
  return (choice) => {
    if (!choice) return [];
    let skills = lists.get(choice);
    if (!skills) {
      const distinct = new Set<KnownSkill>();
      for (let i = choice.first; i <= choice.last && distinct.size < MOST_ALTERNATIVES; i++) distinct.add(hits[i]!.phrase.skill!);
      skills = [...distinct];
      if (choice.isSlashed && isStack(skills)) skills = [];
      lists.set(choice, skills);
    }
    return skills;
  };
}

/** `isKnown`: which skills that come from tags count here. */
function skillsIn(text: string, vocabulary: Vocabulary, isKnown: IsKnown, isTitle = false): Found {
  const clean = plain(text);
  const tokens = tokensOf(clean);
  const { hits, others } = hitsIn(clean, tokens, vocabulary, isKnown);
  const noWords = noWordsOf(clean, tokens);
  const negated = negations(clean, noWords, hits);
  const asked = new Map<KnownSkill, Ask>();
  const refused = new Set<KnownSkill>();
  const meant: Hit[] = [];
  hits.forEach((hit, i) => {
    if (!isMeant(clean, hits, i, isTitle)) return;
    if (negated[i]) refused.add(hit.phrase.skill!);
    else meant.push(hit);
  });
  const mentions = isTitle ? null : mentionsIn(clean, meant);
  const skillsOfChoice = choicesOf(meant);
  meant.forEach(({ phrase }, i) => {
    const skill = phrase.skill!;
    const { strength, choice } = mentions?.[i] ?? { strength: "mentioned", choice: null };
    if (strength === null) return;
    const ask = { strength, alternatives: skillsOfChoice(choice) };
    const known = asked.get(skill);
    asked.set(skill, known ? together(known, ask) : ask);
  });
  for (const skill of asked.keys()) refused.delete(skill);
  return { asked, refused, others: othersIn(clean, noWords, hits, others, isTitle) };
}

const NO_TAGS: IsKnown = () => false;
/** Longer names are no names. */
const LONGEST_NAME = 300;

/** The known skills that a name of the profile or of a source stands for: "React" is React, "Python (FastAPI)" is both. */
function knownIn(vocabulary: Vocabulary, text: string): KnownSkill[] {
  const known = findSkill(vocabulary, text);
  // Without the names of other tags: what a tag names must not depend on them.
  return known && known.origin !== "tag" ? [known] : [...skillsIn(text, vocabulary, NO_TAGS, true).asked.keys()];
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

/** The skills that the tags of a vacancy name, each in one spelling. One that is not known joins the vocabulary, unless its words say nothing. */
export function tagSkills(vocabulary: Vocabulary, { skills }: SkillText): Set<KnownSkill> {
  const named = (tag: string): KnownSkill[] => {
    const known = knownIn(vocabulary, tag);
    return known.length > 0 || isGenericName(tag) ? known : addedSkill(vocabulary, tag, "tag");
  };
  const own = new Map<KnownSkill, KnownSkill>();
  for (const tag of skills ?? []) {
    if (tag.length > LONGEST_NAME) continue;
    let all = vocabulary.tags.get(tag);
    if (!all) vocabulary.tags.set(tag, (all = named(tag)));
    for (const skill of all) if (!own.has(skill.counted_as)) own.set(skill.counted_as, skill);
  }
  return new Set(own.values());
}

const AFTER_OWN_NAME = new Set("ai cloud computing data group labs software systems technologies".split(" "));

/** The skill that is the company's own product: its text names it on every line, "At Snowflake, we ...". */
function ownProduct(vocabulary: Vocabulary, companyName: string): KnownSkill | null {
  const company = companyKey(companyName.slice(0, LONGEST_NAME));
  const last = company.lastIndexOf(" ");
  return findSkill(vocabulary, company) ?? (last > 0 && AFTER_OWN_NAME.has(company.slice(last + 1)) ? findSkill(vocabulary, company.slice(0, last)) : null);
}

/** The skills of a vacancy, each once. `tags`: those of its tags, from `tagSkills`. */
export function askedSkills(vocabulary: Vocabulary, vacancy: SkillText, tags: Set<KnownSkill>): NamedSkills {
  const isKnown: IsKnown = (skill) => tags.has(skill);
  const title = skillsIn(vacancy.title.slice(0, LONGEST_NAME), vocabulary, isKnown, true);
  const text = skillsIn(vacancy.description, vocabulary, isKnown);
  const own = ownProduct(vocabulary, vacancy.company.name);
  const asked = new Map<KnownSkill, NamedIn>();
  for (const skill of title.asked.keys()) asked.set(skill, "title");
  for (const skill of text.asked.keys()) if (!asked.has(skill) && (tags.has(skill) || skill !== own)) asked.set(skill, "text");
  for (const skill of tags) if (!asked.has(skill) && !text.refused.has(skill)) asked.set(skill, "tags");
  return {
    asked: [...asked].map(([skill, named_in]) => {
      const { strength, alternatives } = text.asked.get(skill) ?? PLAIN;
      return { skill, named_in, strength, alternatives: alternatives.filter((other) => other !== skill) };
    }),
    others: [...new Set([...title.others, ...text.others])].filter((skill) => skill.counted_as !== own?.counted_as),
  };
}
