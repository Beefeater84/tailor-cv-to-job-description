// The humanizer: takes the signs of AI writing out of a text. It knows texts, style rules and style findings, and
// nothing of what the texts are for, so that it can move out together with `style/` (see `style/README.md`).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasTerm } from "../contract/writer/text.ts";
import { numbersIn } from "../validator/text.ts";

export interface StyledText {
  id: string;
  /** Items of one list have the same name; null for a text of its own. */
  list: string | null;
  text: string;
  /** Words that must stay as they are: names, terms. */
  keep: string[] | null;
}

export interface StyleFinding {
  rule: string;
  /** The texts it is about; an edit of one of them can be enough. */
  ids: string[];
  quote: string | null;
  reason: string;
}

export interface StyleEdits {
  edits: { id: string; text: string }[];
  flagged: { id: string; reason: string }[] | null;
}

const TEXT = { type: "string", pattern: "\\S" };
const entries = (key: string, description: string): object => ({
  type: "object",
  properties: { id: TEXT, [key]: { ...TEXT, description } },
  required: ["id", key],
  additionalProperties: false,
});

export const HUMANIZER_SCHEMA = {
  type: "object",
  properties: {
    edits: { type: "array", description: "The texts you changed, each whole.", items: entries("text", "The whole new text.") },
    flagged: {
      type: ["array", "null"],
      minItems: 1,
      description: "Texts with a finding only the author can answer, for example what an internal name stands for; null when there are none.",
      items: entries("reason", "What the author has to say."),
    },
  },
  required: ["edits", "flagged"],
  additionalProperties: false,
};

/** `rules`: the style cards and word lists, as Markdown. */
export function humanizerInstructions(rules: string): string {
  return readFileSync(fileURLToPath(new URL("./prompt.md", import.meta.url)), "utf8").replace(/\r\n/g, "\n").replace("{{rules}}", () => rules);
}

const values = (text: string): string => numbersIn(text).map((number) => String(number.values[0])).sort().join(" ");

/** What is wrong with the edits, all at once. An edit changes the wording: numbers and kept words stay. */
export function checkEdits({ edits, flagged }: StyleEdits, texts: StyledText[], findings: StyleFinding[]): string[] {
  const violations: string[] = [];
  const named = new Set(findings.flatMap(({ ids }) => ids));
  edits.forEach(({ id, text }, i) => {
    const at = `/edits/${i}`;
    const old = texts.find((entry) => entry.id === id);
    if (!old || !named.has(id)) return void violations.push(`${at}/id: no finding is about "${id}"`);
    if (edits.findIndex((edit) => edit.id === id) < i) violations.push(`${at}/id: "${id}" is changed twice`);
    if (text.trim() === old.text.trim()) violations.push(`${at}/text: is the same as before`);
    if (/[\r\n]/.test(text)) violations.push(`${at}/text: must be one line`);
    if (values(text) !== values(old.text)) violations.push(`${at}/text: the numbers must stay the same: "${old.text}"`);
    for (const term of old.keep ?? []) if (!hasTerm(text, term)) violations.push(`${at}/text: "${term}" must stay`);
  });
  flagged?.forEach(({ id }, i) => {
    if (!named.has(id)) violations.push(`/flagged/${i}/id: no finding is about "${id}"`);
  });
  for (const { rule, ids } of findings) {
    if (!ids.some((id) => edits.some((edit) => edit.id === id) || flagged?.some((entry) => entry.id === id))) {
      violations.push(`/edits: nothing is done about ${rule} in ${ids.join(", ")}: change a text or flag it`);
    }
  }
  return violations;
}
