// The ranking of a group as the page shows it: facts only, the page has the words. One answer has all vacancies, so that
// their order, their labels and what an opened one says always fit together.
import type { Assessment, FitBand, Range, WorkFormat } from "../../../vacancy-search/src/contract/index.ts";
import { bandOf, bandOfShare, inFinalOrder, inSimilarOrder, rankGroup } from "../../../vacancy-search/src/rank/index.ts";
import type { AssessmentChanges, ComparedExample, FitSkill, Lowering, MarketMap, QuickFit, RankedGroupVacancy, Similarity, Suits, TitleMatch } from "../../../vacancy-search/src/rank/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { readExamples } from "../similar/examples.ts";
import { closeWork, openWork, touchedAt } from "../steps/open.ts";
import { readCandidate, refNames } from "./candidate.ts";
import type { GroupCandidate } from "./candidate.ts";
import { DEFAULT_TOTAL, openToRead } from "./step.ts";

/** What code has compared, without reading the text. */
export interface EstimateView {
  /** How many of the asked skills the profile has; null when too few are known to say. */
  in_common: FitBand | null;
  /** False: the profile has no skills, so nothing can be in common. */
  has_own_skills: boolean;
  covered: Pick<FitSkill, "name" | "state" | "through" | "strength">[] | null;
  missing: Pick<FitSkill, "name" | "strength">[] | null;
  /** Skills the profile does not name, but it has another one of which the text says that one is enough. */
  alternatives: string[] | null;
  /** Skills in the title that the profile does not name. */
  missing_in_title: string[] | null;
  lowered_by: Lowering[] | null;
  title: TitleMatch;
  /** Codes. */
  country: { suits: Suits; asked: string[] | null };
  work_format: WorkFormat | null;
  language: { suits: Suits; asked: string | null; level: string | null };
  years: { asked: Range | null; own: number | null };
}

/** What a model said after reading the text. */
export interface AssessmentView extends Pick<Assessment, "fit" | "reason" | "assessed_at"> {
  covered: { requirement: string; shown_by: string[] }[] | null;
  missing: string[] | null;
  restrictions: Pick<NonNullable<Assessment["restrictions"]>[number], "kind" | "text" | "quote" | "stops">[] | null;
  outdated: AssessmentChanges | null;
}

export interface RankedView {
  id: string;
  /** What the order goes by; null without a profile. */
  band: FitBand | null;
  estimate: EstimateView | null;
  assessment: AssessmentView | null;
  /** To the closest vacancy of the group; null when the group has none, and for one that is in the group itself. It says nothing about the fit. */
  similarity: Omit<Similarity, "score"> | null;
  /** The vacancy of the group that this one is. */
  same_as: string | null;
}

export interface RankingView {
  profile: "ready" | "missing" | "broken";
  /** Why the profile cannot be read. */
  problem: string | null;
  /** In the final order; without a profile, in the order of the found list. */
  vacancies: RankedView[];
  /** The ids, the most similar to the vacancies of the group first; null when there is nothing to compare with. */
  by_similarity: string[] | null;
  /** The vacancies of the group that can be read. */
  examples: ComparedExample[];
  /** Without those being read now: how many the button would have read, and how many it leaves out as poor by the estimate. */
  to_read: number;
  poor_left_out: number;
  market: MarketMap;
}

function estimateView({ skill_share, is_uncertain, covered, missing, title, country, work_format, language, years, lowered_by }: QuickFit, hasOwnSkills: boolean): EstimateView {
  const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);
  const lacking = missing?.filter(({ strength }) => strength !== "alternative") ?? [];
  const inTitle = missing?.filter(({ named_in }) => named_in === "title").map(({ name }) => name) ?? [];
  return {
    in_common: is_uncertain || skill_share === null ? null : bandOfShare(skill_share),
    has_own_skills: hasOwnSkills,
    covered: covered?.map(({ name, state, through, strength }) => ({ name, state, through, strength })) ?? null,
    missing: orNull(lacking.map(({ name, strength }) => ({ name, strength }))),
    alternatives: orNull((missing ?? []).filter(({ strength }) => strength === "alternative").map(({ name }) => name)),
    missing_in_title: orNull(inTitle),
    lowered_by,
    title: title.match,
    country: { suits: country.suits, asked: country.asked },
    work_format: work_format.asked,
    language: { suits: language.suits, asked: language.asked, level: language.profile },
    years: { asked: years.asked, own: years.profile },
  };
}

function assessmentView({ fit, reason, covered, missing, restrictions, assessed_at }: Assessment, outdated: AssessmentChanges | null, names: Map<string, string>): AssessmentView {
  return {
    fit,
    reason,
    assessed_at,
    // A unit that has left the profile since then has no name any more.
    covered: covered?.map(({ requirement, profile_refs }) => ({ requirement, shown_by: [...new Set(profile_refs.flatMap((ref) => names.get(ref) ?? []))] })) ?? null,
    missing: missing?.map(({ requirement }) => requirement) ?? null,
    restrictions: restrictions?.map(({ kind, text, quote, stops }) => ({ kind, text, quote, stops })) ?? null,
    outdated,
  };
}

/** Which found vacancies of a group are being read now, and since when. */
export const openReadings = (root: string, groupId: string, now = new Date()): { ids: string[]; since: string | null } => openWork(root, "assessment", groupId, now);

/** The last sign of life of the windows that read them; null when none is open. */
export const readingTouchedAt = (root: string, groupId: string, now = new Date()): string | null => touchedAt(root, "assessment", groupId, now);

/** The user says that the window is closed: its vacancies can be read again at once. */
export const closeReadings = (store: Store, root: string, groupId: string): number => closeWork(store, root, "assessment", groupId);

export function rankingView(store: Store, root: string, groupId: string): RankingView {
  let candidate: GroupCandidate | null = null;
  let problem: string | null = null;
  try {
    candidate = readCandidate(root);
  } catch (error) {
    problem = (error as Error).message;
  }
  const { vacancies: ranked, market, examples } = rankGroup(store, root, groupId, candidate, readExamples(store, root, groupId).examples);
  const names = candidate ? refNames(candidate.brief) : new Map<string, string>();
  const beingRead = new Set(openReadings(root, groupId).ids);
  const free = ranked.filter(({ found_vacancy_id }) => !beingRead.has(found_vacancy_id));
  const { readable, poorLeftOut } = candidate ? openToRead(free, { ids: null, poor: false }) : { readable: [], poorLeftOut: 0 };
  const similarityOf = ({ similarity }: RankedGroupVacancy): RankedView["similarity"] => {
    if (!similarity) return null;
    const { band, example, shared_skills, title, seniority, work_format } = similarity;
    return { band, example, shared_skills, title, seniority, work_format };
  };
  const viewOf = (entry: RankedGroupVacancy): RankedView => ({
    id: entry.found_vacancy_id,
    band: bandOf(entry),
    estimate: entry.fit && estimateView(entry.fit, (candidate?.summary.skills ?? null) !== null),
    assessment: entry.assessment && assessmentView(entry.assessment, entry.outdated, names),
    similarity: similarityOf(entry),
    same_as: entry.same_as,
  });
  return {
    profile: candidate ? "ready" : problem === null ? "missing" : "broken",
    problem,
    vacancies: inFinalOrder(ranked).map(viewOf),
    by_similarity: examples.some(({ is_comparable }) => is_comparable) ? inSimilarOrder(ranked).map(({ found_vacancy_id }) => found_vacancy_id) : null,
    examples,
    to_read: Math.min(readable.length, DEFAULT_TOTAL),
    poor_left_out: poorLeftOut,
    market,
  };
}
