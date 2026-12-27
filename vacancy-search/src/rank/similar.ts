// How similar the found vacancies are to the example vacancies of a group, by code alone, with the facts it rests on.
// Every number that decides is in `RULES`.
import { ALIKE, SURELY_ALIKE, isPartOf, likeness, openingText, textWords } from "../collect/index.ts";
import type { OpeningText, TextWords } from "../collect/index.ts";
import { companyKey, fold, titleKey, words } from "../contract/index.ts";
import type { WorkFormat } from "../contract/index.ts";
import type { MarkedVacancy } from "../storage/index.ts";
import { comparedTitle, titleLikeness } from "./profession.ts";
import type { ComparedTitle, TitleLikeness } from "./profession.ts";
import type { AskedSkill } from "./skills.ts";
import type { KnownSkill } from "./vocabulary.ts";
import { GENERAL_WEIGHT, placeWeight, tagFactor } from "./weight.ts";

const RULES = {
  /** The score from which a vacancy is in the band. Two texts for one job rarely share more than two thirds of their skills. */
  very_similar: 0.5,
  similar: 0.3,
  /** Shared skills that a band needs besides, without the general ones: one of two is half, and says nothing. A text that names few is similar at most. */
  shared_for_very_similar: 5,
  shared_for_similar: 2,
  /** With fewer recognised skills, without the general ones, a text cannot be compared. */
  enough_skills: 3,
  /** Added to the part of the skills that is shared. */
  title: { same: 0.12, same_field: 0, close: -0.08, other: 0, unknown: 0 } satisfies Record<TitleLikeness, number>,
  seniority: { same: 0.03, near: 0, different: -0.06, unknown: 0 } satisfies Record<LevelLikeness, number>,
  work_format: { same: 0.03, different: -0.03, unknown: 0 } satisfies Record<Similarity["work_format"], number>,
  /** A skill of every found vacancy weighs 1, a rare one up to this much more. */
  most_for_rare: 2,
  /** Texts that share this much of their skills are compared word by word, to find an example published again. */
  maybe_the_same: 0.85,
  /** Under another name of the company, shorter texts are alike by chance. */
  enough_words: 50,
  /** With this many words that the other text does not have, a text can be about another opening: then it counts as one. */
  words_of_its_own: 30,
};

/** A vacancy of the group. What only a source knows is null when it was added by its address. */
export interface ExampleVacancy {
  /** In `data/vacancies/`. */
  id: string;
  title: string;
  company: string;
  /** Markdown. */
  description: string;
  skills: string[] | null;
  work_format: WorkFormat | null;
  seniority: string | null;
}

/** unknown: too few skills are recognised in the vacancy, or in every example. */
export type SimilarityBand = "very_similar" | "similar" | "little" | "unknown";

/** near: one step apart, such as Senior and Lead. */
export type LevelLikeness = "same" | "near" | "different" | "unknown";

export interface Similarity {
  band: SimilarityBand;
  /** From 0 to 1, to choose the closest example. */
  score: number;
  /** Id of the example it is closest to; the facts below are about the two. */
  example: string;
  /** Names, the most telling first, the ones asked for nearly everywhere last; null when there are none. */
  shared_skills: string[] | null;
  title: TitleLikeness;
  seniority: LevelLikeness;
  work_format: "same" | "different" | "unknown";
}

export interface SimilarityOfFound {
  /** Null for a vacancy that is one of the examples itself. */
  similarity: Similarity | null;
  /** The example that this vacancy is, also under another address. */
  same_as: string | null;
}

export interface ComparedExample {
  id: string;
  title: string;
  company: string;
  /** False: too few skills are recognised, so nothing is compared with its text. */
  is_comparable: boolean;
  /** How similar the closest other example is to it. Null for the only one. `little`: this one is of another kind. */
  closest: { example: string; band: SimilarityBand } | null;
}

interface Weighed {
  name: string;
  weight: number;
  isGeneral: boolean;
  /** Known only from tags of sources: one that is not shared says only that the sources name things in other words. */
  isOnlyTag: boolean;
}

/** One vacancy, read once and compared with many. */
interface Compared {
  title: ComparedTitle;
  level: Level | null;
  work_format: WorkFormat | null;
  skills: Map<KnownSkill, Weighed>;
  /** The weight of all skills but those known only from tags. */
  weight: number;
  isComparable: boolean;
}

/** From the lowest to the highest that it can mean. */
type Level = readonly [number, number];

const TITLE_LEVELS: readonly [RegExp, Level][] = [
  [/^(?:head|director|vp|chief|cto)$/, [5, 5]],
  [/^(?:lead|staff|principal|expert)$/, [4, 4]],
  [/^(?:senior|sr)$/, [3, 3]],
  [/^(?:mid|middle)$/, [2, 2]],
  [/^associate$/, [1, 2]],
  [/^(?:junior|jr|entry)$/, [1, 1]],
  [/^(?:intern|internship|trainee|werkstudent(?:in)?|praktikant(?:in)?|praktikum)$/, [0, 0]],
];
/** The levels of LinkedIn. */
const SOURCE_LEVELS: Record<string, Level> = { internship: [0, 0], "entry level": [1, 1], associate: [1, 2], "mid-senior level": [2, 3], director: [5, 5], executive: [5, 5] };

/** The title says it better than the source, whose levels are wide. */
function levelOf(title: string, seniority: string | null): Level | null {
  const parts = words(title.slice(0, 300));
  return TITLE_LEVELS.find(([name]) => parts.some((word) => name.test(word)))?.[1] ?? (seniority === null ? null : (SOURCE_LEVELS[fold(seniority.trim())] ?? null));
}

function compareLevels(a: Level | null, b: Level | null): LevelLikeness {
  if (a === null || b === null) return "unknown";
  const apart = Math.max(a[0] - b[1], b[0] - a[1]);
  return apart <= 0 ? "same" : apart === 1 ? "near" : "different";
}

/** `rarity`: how much more a skill weighs than one that every found vacancy names. */
function prepare(title: string, seniority: string | null, work_format: WorkFormat | null, asked: AskedSkill[], rarity: (skill: KnownSkill) => number): Compared {
  const weighed = asked.map(({ skill, named_in, strength }) => ({ skill, named_in, weight: skill.general ? GENERAL_WEIGHT : placeWeight(named_in, strength) }));
  const factor = tagFactor(weighed);
  const skills = new Map<KnownSkill, Weighed>();
  for (const { skill, named_in, weight } of weighed) {
    skills.set(skill.counted_as, { name: skill.name, weight: weight * (named_in === "tags" ? factor : 1) * (skill.general ? 1 : rarity(skill.counted_as)), isGeneral: skill.general, isOnlyTag: skill.origin === "tag" });
  }
  const own = [...skills.values()].filter(({ isOnlyTag }) => !isOnlyTag);
  return {
    title: comparedTitle(title),
    level: levelOf(title, seniority),
    work_format,
    skills,
    weight: own.reduce((sum, skill) => sum + skill.weight, 0),
    isComparable: own.filter(({ isGeneral }) => !isGeneral).length >= RULES.enough_skills,
  };
}

const SHOWN_SKILLS = 8;
const rounded = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

/** `part`: the part of the skills that is shared, before the facts. */
function compare(vacancy: Compared, example: Compared, exampleId: string): { similarity: Similarity; part: number } {
  let [ofVacancy, ofExample, tagsOfVacancy, tagsOfExample] = [0, 0, 0, 0];
  const shared: Weighed[] = [];
  for (const [skill, own] of vacancy.skills) {
    const other = example.skills.get(skill);
    if (!other) continue;
    ofVacancy += own.weight;
    ofExample += other.weight;
    if (own.isOnlyTag) tagsOfVacancy += own.weight;
    if (other.isOnlyTag) tagsOfExample += other.weight;
    shared.push({ ...other, weight: own.weight * other.weight });
  }
  // The part of each text that the other has too, and the middle of the two: a short text that is all in a long one is
  // neither the same nor something else.
  const part = shared.length === 0 ? 0 : Math.sqrt((ofVacancy / (vacancy.weight + tagsOfVacancy)) * (ofExample / (example.weight + tagsOfExample)));
  const title = titleLikeness(vacancy.title, example.title);
  const seniority = compareLevels(vacancy.level, example.level);
  const work_format = vacancy.work_format === null || example.work_format === null ? "unknown" : vacancy.work_format === example.work_format ? "same" : "different";
  const score = rounded(part + RULES.title[title] + RULES.seniority[seniority] + RULES.work_format[work_format]);
  const count = shared.filter(({ isGeneral }) => !isGeneral).length;
  let band: SimilarityBand = "little";
  // Another profession is sure from the title alone: a recruiter for Python developers is no Python developer.
  if (title !== "other") {
    if (!vacancy.isComparable || !example.isComparable) band = "unknown";
    else if (score >= RULES.very_similar && count >= RULES.shared_for_very_similar && title !== "close") band = "very_similar";
    else if (score >= RULES.similar && count >= RULES.shared_for_similar) band = "similar";
  }
  const names = shared.sort((a, b) => Number(a.isGeneral) - Number(b.isGeneral) || b.weight - a.weight).map(({ name }) => name);
  return { similarity: { band, score, example: exampleId, shared_skills: names.length > 0 ? names.slice(0, SHOWN_SKILLS) : null, title, seniority, work_format }, part };
}

export const BAND_HEIGHT: Record<SimilarityBand, number> = { little: 0, unknown: 1, similar: 2, very_similar: 3 };

const closer = (a: Similarity, b: Similarity): number => BAND_HEIGHT[b.band] - BAND_HEIGHT[a.band] || b.score - a.score;

/** A text for comparing word by word, read when it is first needed. */
interface ReadText {
  text: () => OpeningText;
  /** Without the paragraphs that stand in several vacancies of the company. */
  own: () => TextWords;
}

/** How alike the texts of one opening are; 0 when they may be of two. A wrong "same" hides the best match, so any doubt says two. */
function sameText(a: ReadText, b: ReadText): number {
  const [wordsA, wordsB] = [a.text().words, b.text().words];
  const alike = likeness(wordsA, wordsB);
  if (alike >= SURELY_ALIKE) return alike;
  // One site gives the whole page, another only a part of it.
  if (alike < ALIKE && !isPartOf(wordsA, wordsB)) return 0;
  const [ownA, ownB] = [a.own(), b.own()];
  const shorter = Math.min(ownA.list.length, ownB.list.length);
  if (shorter === 0) return 0;
  const own = likeness(ownA, ownB);
  if (own < ALIKE) return isPartOf(ownA, ownB) ? Math.max(alike, own, ALIKE) : 0;
  const common = (own * (ownA.list.length + ownB.list.length)) / 2;
  return shorter - common < RULES.words_of_its_own ? alike : 0;
}

/** An agency publishes the text of a company as it is. */
function sameUnderAnotherName({ words: a }: OpeningText, { words: b }: OpeningText): number {
  if (Math.min(a.list.length, b.list.length) < RULES.enough_words) return 0;
  const alike = likeness(a, b);
  return alike >= SURELY_ALIKE ? alike : 0;
}

/** The paragraphs that stand in several of these texts. */
function sharedIn(texts: OpeningText[]): Set<string> {
  const [seen, shared] = [new Set<string>(), new Set<string>()];
  for (const { paragraphs } of texts) for (const paragraph of new Set(paragraphs)) (seen.has(paragraph) ? shared : seen).add(paragraph);
  return shared;
}

function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

/** The skills of the found vacancies and of the examples, from one vocabulary and in the given order. */
export interface SkillsOf {
  found: AskedSkill[][];
  examples: AskedSkill[][];
}

/** Compares each found vacancy with each example; the closest one counts, because a group can have two kinds of examples. */
export function compareWithExamples(found: MarkedVacancy[], examples: ExampleVacancy[], skills: SkillsOf): { found: SimilarityOfFound[]; examples: ComparedExample[] } {
  const counts = new Map<KnownSkill, number>();
  for (const asked of skills.found) for (const { skill } of asked) counts.set(skill.counted_as, (counts.get(skill.counted_as) ?? 0) + 1);
  const rarity = (skill: KnownSkill): number => 1 + Math.min(RULES.most_for_rare, Math.log((found.length + 1) / ((counts.get(skill) ?? 0) + 1)));

  const sharedAt = new Map<string, Set<string>>();
  const sharedOf = (company: string): Set<string> => {
    const shared = sharedAt.get(company) ?? sharedIn(vacancies.filter((each) => each.company === company).map(({ text }) => text()));
    sharedAt.set(company, shared);
    return shared;
  };
  const readText = (company: string, description: string): ReadText => {
    const text = once(() => openingText(description));
    return { text, own: once(() => textWords(text().paragraphs.filter((paragraph) => !sharedOf(company).has(paragraph)).join("\n"))) };
  };
  const known = examples.map((example, i) => {
    const company = companyKey(example.company);
    return { example, compared: prepare(example.title, example.seniority, example.work_format, skills.examples[i]!, rarity), ...readText(company, example.description), company, title: titleKey(example.title) };
  });
  const closestOf = (vacancy: Compared, others: typeof known): { similarity: Similarity; part: number }[] => {
    // An example with too little text says nothing about the others, unless there is no better one.
    const comparable = others.filter(({ compared }) => compared.isComparable);
    return (comparable.length > 0 ? comparable : others).map(({ example, compared }) => compare(vacancy, compared, example.id)).sort((a, b) => closer(a.similarity, b.similarity));
  };

  const vacancies = found.map(({ vacancy }, i) => {
    const company = companyKey(vacancy.company.name);
    return {
      compared: prepare(vacancy.title, vacancy.seniority, vacancy.work_format, skills.found[i]!, rarity),
      ...readText(company, vacancy.description),
      company,
      title: once(() => titleKey(vacancy.title)),
    };
  });

  /** The examples that are found vacancies themselves, by the place of the found one. */
  const sameAs = new Map<number, string>();
  for (const one of known) {
    const { id } = one.example;
    const own = found.flatMap(({ mark }, i) => (mark.vacancy_id === id ? [i] : []));
    // The search kept the others apart from it, so they are other vacancies, however alike the texts are.
    if (own.length > 0) {
      for (const i of own) sameAs.set(i, id);
      continue;
    }
    // At most one is the example, because the search kept them apart from each other.
    const best = { i: -1, alike: 0 };
    for (const [i, other] of vacancies.entries()) {
      if (found[i]!.mark.vacancy_id !== null) continue;
      const isSameCompany = other.company === one.company;
      // Few pairs come further: reading the words of every text would take longer than all the rest.
      if (!isSameCompany && compare(other.compared, one.compared, id).part < RULES.maybe_the_same) continue;
      // Another team or place in the title is another opening.
      if (other.title() !== one.title) continue;
      const alike = isSameCompany ? sameText(one, other) : sameUnderAnotherName(one.text(), other.text());
      if (alike > best.alike) Object.assign(best, { i, alike });
    }
    if (best.i >= 0) sameAs.set(best.i, id);
  }

  return {
    found: vacancies.map(({ compared }, i): SimilarityOfFound => {
      if (known.length === 0) return { similarity: null, same_as: null };
      const same_as = sameAs.get(i) ?? null;
      return { similarity: same_as === null ? closestOf(compared, known)[0]!.similarity : null, same_as };
    }),
    examples: known.map(({ example, compared }) => {
      const others = known.filter((other) => other.example !== example);
      const closest = others.length > 0 ? closestOf(compared, others)[0]!.similarity : null;
      return { id: example.id, title: example.title, company: example.company, is_comparable: compared.isComparable, closest: closest && { example: closest.example, band: closest.band } };
    }),
  };
}
