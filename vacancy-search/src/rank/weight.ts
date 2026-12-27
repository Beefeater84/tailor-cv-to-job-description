// How much a skill weighs in a vacancy, by where and how strongly it is named. The fit and the similarity share it.
import type { NamedIn } from "./skills.ts";
import type { Strength } from "./strength.ts";

const PLACE_WEIGHT: Record<NamedIn, number> = { title: 3, text: 1, tags: 0.5 };
/** In the text. A skill in the title keeps the weight of the title. */
const STRENGTH_WEIGHT: Record<Strength | "alternative", number> = { must_have: 2, required: 1.25, mentioned: 1, nice_to_have: 0.5, alternative: 0.25 };
/** Of a skill that is asked for nearly everywhere. */
export const GENERAL_WEIGHT = 0.3;
const TAGS_LIMIT = 0.5;

export const placeWeight = (named_in: NamedIn, strength: Strength | "alternative"): number => (named_in === "text" ? STRENGTH_WEIGHT[strength] : PLACE_WEIGHT[named_in]);

/**
 * What the weights of the tags are multiplied with: some sources add thirty tags to a text with three skills, so all tags
 * together weigh at most half of the text.
 */
export function tagFactor(entries: { named_in: NamedIn; weight: number }[]): number {
  let own = 0;
  let tags = 0;
  for (const { named_in, weight } of entries) {
    if (named_in === "tags") tags += weight;
    else own += weight;
  }
  return own > 0 && tags > own * TAGS_LIMIT ? (own * TAGS_LIMIT) / tags : 1;
}
