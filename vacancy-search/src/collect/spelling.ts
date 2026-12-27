// Words of job titles that are written as one word, as two or with a hyphen: "Fullstack", "Full Stack", "Full-Stack".
import { fold, words } from "../contract/words.ts";

const PAIRS = [["front", "end"], ["back", "end"], ["full", "stack"], ["dev", "ops"]] as const;

const ANY = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PAIRS.map((pair) => pair.join("[ -]?")).join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** Only a space or a hyphen stands between: in "Head of Sales Back, End User" these are two words. After `fold`. */
const SPLIT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PAIRS.map((pair) => pair.join("(?:\\s+|[-\\u2010])")).join("|")})(?![\\p{L}\\p{N}])`, "gu");

/** The words of a title, with these written as one word. */
export function titleWordsOf(title: string): string[] {
  return words(fold(title).replace(SPLIT, (found) => found.replace(/[^a-z]/g, "")));
}

/** The title as it is, then in its other spellings: for a source that searches by the letters. */
export function titleSpellings(title: string): string[] {
  const spelled = ["", " ", "-"].map((between) =>
    title.replace(ANY, (found) => {
      const [first] = PAIRS.find((pair) => found.toLowerCase().replace(/[ -]/, "") === pair.join(""))!;
      return found.slice(0, first.length) + between + found.slice(first.length).replace(/^[ -]/, "");
    }),
  );
  const seen = new Set<string>();
  return [title, ...spelled].filter((each) => !seen.has(each.toLowerCase()) && seen.add(each.toLowerCase()));
}
