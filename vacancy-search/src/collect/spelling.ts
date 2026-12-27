// Words of job titles that are written as one word, as two or with a hyphen: "Fullstack", "Full Stack", "Full-Stack".
import { words } from "../contract/words.ts";

const PAIRS = [["front", "end"], ["back", "end"], ["full", "stack"], ["dev", "ops"]] as const;

const SPLIT = PAIRS.map(([first, second]) => [new RegExp(`(?<![^ ])${first} ${second}(?![^ ])`, "g"), first + second] as const);
const ANY = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PAIRS.map((pair) => pair.join("[ -]?")).join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** The words of a title, with these written as one word. */
export function titleWordsOf(title: string): string[] {
  const text = SPLIT.reduce((all, [pattern, joined]) => all.replace(pattern, joined), words(title).join(" "));
  return text === "" ? [] : text.split(" ");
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
