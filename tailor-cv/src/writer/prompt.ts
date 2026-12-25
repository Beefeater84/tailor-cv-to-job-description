// The instructions of a step: a template in `prompts/` with the rule cards of today in it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CARDS_ROOT, renderCard, ruleCards, thresholds, writingRules } from "./cards.ts";

export type PromptName = "analysis" | "requirements" | "match" | "cv";

/**
 * Fills a template. `{{#name}}…{{/name}}` stays only when `name` is in `parts`; `{{card:GEN-13}}` is the rule of a card;
 * `{{writing-rules}}` is every card about the text of a CV; `{{line_characters}}` is a value of `rules/thresholds.json`.
 */
export function buildInstructions(name: PromptName, parts: string[] = [], cardsRoot = CARDS_ROOT): string {
  let text = readFileSync(fileURLToPath(new URL(`./prompts/${name}.md`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
  // Parts can be nested, so again until none is left.
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/\{\{#(\w+)\}\}(\n?)([\s\S]*?)\{\{\/\1\}\}\n?/g, (block, part: string, _newline, content: string) =>
      parts.includes(part) ? content + (block.endsWith("\n") ? "\n" : "") : block.startsWith(`{{#${part}}}\n`) || !block.endsWith("\n") ? "" : "\n",
    );
  }
  const limits = thresholds(cardsRoot);
  return text
    .replace(/\{\{([\w:-]+)\}\}/g, (_, key: string) => {
      if (key === "writing-rules") return writingRules(cardsRoot);
      if (key in limits) return String(limits[key as keyof typeof limits]);
      const card = key.startsWith("card:") ? ruleCards(cardsRoot).find(({ id }) => id === key.slice(5)) : undefined;
      if (!card) throw new Error(`prompts/${name}.md: nothing to put in place of {{${key}}}`);
      return renderCard(card, ["Rule", "Limits"]);
    })
    .replace(/\n{3,}/g, "\n\n");
}
