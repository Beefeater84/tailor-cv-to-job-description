// The rule cards of `rules/` and `style/`, read when a prompt is built: a changed card changes the prompt. The format of
// a card is in `rules/README.md`.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder with `rules/` and `style/`. */
export const CARDS_ROOT = fileURLToPath(new URL("../../", import.meta.url));

export interface RuleCard {
  /** For example "EXP-02". */
  id: string;
  title: string;
  /** Path from the root of the module, for example "rules/cv/experience.md". */
  file: string;
  /** From 0 to 1; null for a rule about the behaviour of the agent. */
  weight: number | null;
  /** Every field of the card by its name, for example "Rule", "Check", "Limits". */
  fields: Record<string, string>;
}

/** First values of ADR 43 and the measure of a printed line; the prompts and the validator read the same file. */
export interface Thresholds {
  copied_words_in_a_row: number;
  skills_in_the_order_of_a_vacancy: number;
  many_skills: number;
  style_score_warning_in_the_eu: number;
  career_gap_months: number;
  list_items_with_one_opening: number;
  /** Characters that fit on one line of the printed CV. */
  line_characters: number;
  /** Text under this size counts as hidden (GEN-11). */
  smallest_font_pt: number;
}

function markdownFiles(root: string, folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "README.md")
    .map(({ name }) => `${folder}/${name}`)
    .sort();
}

const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");

function parseCards(file: string, text: string): RuleCard[] {
  // A card ends at the next heading.
  return text
    .split(/^(?=#{1,3} )/m)
    .filter((part) => part.startsWith("### "))
    .map((part) => {
      const [heading = "", ...lines] = part.trimEnd().split("\n");
      const [, id, title] = /^### ([A-Z]+-\d+) — (.+)$/.exec(heading) ?? [];
      if (!id || !title) throw new Error(`${file}: not a heading of a rule card: "${heading}"`);
      const fields: Record<string, string> = {};
      let name = "";
      for (const line of lines) {
        const [, field, value] = /^- ([A-Z][A-Za-z ]*): (.*)$/.exec(line) ?? [];
        if (field !== undefined) fields[(name = field)] = value ?? "";
        else if (name !== "" && line.trim() !== "") fields[name] += `\n${line}`;
      }
      for (const required of ["Applies to", "Rule", "Weight", "Check"]) {
        if (!fields[required]) throw new Error(`${file}: ${id} has no "${required}"`);
      }
      const weight = Number.parseFloat(fields.Weight ?? "");
      return { id, title, file, weight: Number.isNaN(weight) ? null : weight, fields };
    });
}

/** Every card, the rules for the CV first, then the style. */
export function ruleCards(root = CARDS_ROOT): RuleCard[] {
  return ["rules", "rules/cv", "style"].flatMap((folder) => markdownFiles(root, folder)).flatMap((file) => parseCards(file, read(root, file)));
}

/** The phrases of a list by its path, for example "rules/lists/cliches.md", without the sources in brackets. */
export function phraseLists(root = CARDS_ROOT): Map<string, string[]> {
  return new Map(
    ["rules/lists", "style/lists"]
      .flatMap((folder) => markdownFiles(root, folder))
      .map((file) => [file, [...read(root, file).matchAll(/^- (.+?)(?: \([^()]*\))?$/gm)].map(([, phrase]) => phrase ?? "")]),
  );
}

export function thresholds(root = CARDS_ROOT): Thresholds {
  return JSON.parse(read(root, "rules/thresholds.json")) as Thresholds;
}

/** One card with the given fields, Markdown. */
export function renderCard({ id, title, weight, fields }: RuleCard, names: string[]): string {
  const lines = names.flatMap((name) => (fields[name] && fields[name] !== "none" ? [`- ${name}: ${fields[name]}`] : []));
  return [`### ${id}: ${title}${weight === null ? "" : ` (weight ${weight})`}`, ...lines].join("\n");
}

/** The cards that say something about the text of a CV. The others are about the work of the agent or the cover letter. */
export function cvCards(root = CARDS_ROOT): RuleCard[] {
  return ruleCards(root).filter(({ file, weight, fields }) => weight !== null && (file.startsWith("style/") || /^CV\b/.test(fields["Applies to"] ?? "")));
}

/** What the writing prompt says about the rules: the cards, the phrase lists and the limits the check uses. */
export function writingRules(root = CARDS_ROOT): string {
  const cards = cvCards(root).map((card) => renderCard(card, ["Rule", "Check", "Limits"]));
  const lists = [...phraseLists(root)].map(([file, phrases]) => `- \`${file.split("/").slice(1).join("/")}\`: ${phrases.join("; ")}`);
  const limits = Object.entries(thresholds(root)).map(([name, value]) => `- ${name.replaceAll("_", " ")}: ${value}`);
  return [...cards, `### Phrase lists\n${lists.join("\n")}`, `### Limits of the check\n${limits.join("\n")}`].join("\n\n");
}
