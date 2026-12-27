// The found vacancies of a group, the most similar to its vacancies first.
import { inSimilarOrder, rankGroup } from "../../../vacancy-search/src/rank/index.ts";
import type { GroupRanking } from "../../../vacancy-search/src/rank/index.ts";
import type { Store } from "../../../vacancy-search/src/storage/index.ts";
import { readCandidate } from "../rank/index.ts";
import { readExamples } from "./examples.ts";

export interface SimilarGroup extends GroupRanking {
  /** Vacancies of the group whose file cannot be read, so nothing is compared with them. */
  unreadable: string[];
}

/** With the ranking, because it orders vacancies that are equally similar. Without a profile only the similarity does. */
export function similarGroup(store: Store, root: string, groupId: string): SimilarGroup {
  const { examples, unreadable } = readExamples(store, root, groupId);
  const ranking = rankGroup(store, root, groupId, readCandidate(root), examples);
  return { ...ranking, vacancies: inSimilarOrder(ranking.vacancies), unreadable };
}
