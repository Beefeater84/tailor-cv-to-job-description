// The text of a CV and what counts as shown by it: passages, addresses, phones and language levels, as whole words.

const WORD = String.raw`[\p{L}\p{N}]`;
const BULLETS = /[•▪■◦●○‣∙◆➢✓]/g;

/** The same text for the same characters: ligatures, typographic quotes and dashes, bullets and spaces are made equal. */
export function normalizeText(text: string): string {
  return (
    text
      .normalize("NFKC")
      // A soft hyphen at the end of a line is a broken word; anywhere else it is not visible.
      .replace(/\u00AD(?=[^\S\n]*(?:\n|$))/g, "-")
      .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
      .replace(/[‘’‚‛]/g, "'")
      .replace(/[“”„‟]/g, '"')
      .replace(/[‐‑‒–—―−]/g, "-")
      .replace(BULLETS, " ")
      .replace(/[^\S\n]*\n\s*/g, "\n")
      .replace(/[^\S\n]+/g, " ")
      .trim()
  );
}

export const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

// A match is never a part of a word, a number, an amount, a range or an address: "9%" is not in "99.9%", "$1" not in
// "$1,200", "C" not in "C++", "Java" not in "JavaScript", "2" not in "1-2".
const BEFORE_WORD = String.raw`(?<!${WORD}|${WORD}[.@])`;
const BEFORE_NUMBER = String.raw`(?<!\d[.,:/-]|[$€£¥])(?<!(?<!\d)\d{1,3} (?=\d{3}(?!\d)))`;
const AFTER_WORD = String.raw`(?!${WORD}|\+\+|\+(?!${WORD})|#|@|\.(?!js(?!${WORD}))${WORD})`;
const AFTER_NUMBER = String.raw`(?![.,:/-]\d| ?%| \d{3}(?!\d))`;

/** The pattern of a passage in normalized text; null when the passage has no letter or digit. */
function passagePattern(passage: string, ignoreCase: boolean): RegExp | null {
  const characters = [...normalizeText(passage).replace(/\s+/g, " ")];
  const [first = "", last = ""] = [characters[0], characters.at(-1)];
  const is = (kind: RegExp, character = ""): boolean => kind.test(character);
  if (!characters.some((character) => is(/[\p{L}\p{N}]/u, character))) return null;
  const body = characters.map((character, i) => {
    if (character === " ") return String.raw`\s+`;
    if (character === "-") return String.raw`-\s*`;
    // "CI/" and "CD" on two lines.
    if (character === "/") return String.raw`\/\n?`;
    const inWord = is(/\p{L}/u, character) && is(/\p{L}/u, characters[i + 1]);
    return escapeRegExp(character) + (inWord ? String.raw`(?:-\n)?` : "");
  });
  const start = (is(/[\p{L}\p{N}]/u, first) ? BEFORE_WORD : "") + (is(/\d/, first) ? BEFORE_NUMBER : "");
  const end = (is(/[\p{L}\p{N}]/u, last) ? AFTER_WORD : "") + (is(/\d/, last) ? AFTER_NUMBER : "");
  return new RegExp(start + body.join("") + end, ignoreCase ? "giu" : "gu");
}

/** A part of the normalized text, by position. */
export interface Span {
  start: number;
  end: number;
}

/** Whether the text has the passage, as whole words and numbers. White space and broken words do not matter. */
export function contains(text: string, passage: string, options: { ignoreCase?: boolean } = {}): boolean {
  return passagePattern(passage, options.ignoreCase ?? false)?.test(normalizeText(text)) ?? false;
}

export interface CvLine extends Span {
  /** The line as the PDF has it. */
  raw: string;
}

/** The text of a CV with positions, so that a fact has a place and not only a match. */
export class CvText {
  readonly text: string;
  readonly lines: CvLine[] = [];

  constructor(source: string) {
    const parts: string[] = [];
    let start = 0;
    for (const raw of source.split("\n")) {
      const line = normalizeText(raw);
      if (line === "") continue;
      parts.push(line);
      this.lines.push({ raw: raw.trim(), start, end: start + line.length });
      start += line.length + 1;
    }
    this.text = parts.join("\n");
  }

  /** Every place of a passage. */
  find(passage: string, options: { ignoreCase?: boolean } = {}): Span[] {
    const pattern = passagePattern(passage, options.ignoreCase ?? false);
    if (!pattern) return [];
    return [...this.text.matchAll(pattern)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  }

  /** The number of the line at a position. */
  lineAt(position: number): number {
    return Math.max(0, this.lines.findLastIndex((line) => line.start <= position));
  }

  linesOf(spans: Span[]): number[] {
    const numbers = this.lines.flatMap((line, i) => (spans.some((span) => overlaps(span, line)) ? [i] : []));
    return numbers;
  }

  slice(span: Span): string {
    return this.text.slice(span.start, span.end);
  }

  /** The whole lines the spans are on, as the PDF has them: what stands before and after a quote is seen with it. */
  wholeLines(spans: Span[]): string {
    return this.linesOf(spans).map((i) => this.lines[i]?.raw ?? "").join("\n");
  }
}

export const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end;
export const inside = (inner: Span, outers: Span[]): boolean =>
  outers.some((outer) => outer.start <= inner.start && inner.end <= outer.end);

/** An address without what a CV leaves out: "https://www.linkedin.com/in/a/" is "linkedin.com/in/a". */
const bareAddress = (address: string): string =>
  address.toLowerCase().replace(/^(?:https?:\/\/|mailto:)/, "").replace(/^www\./, "").replace(/[.:]$/, "").replace(/\/$/, "");

/** Whether whole lines of a CV have the web or email address, as a whole. */
export function hasAddress(lines: string, address: string): boolean {
  const text = normalizeText(lines);
  // An address may be broken over two lines after one of its own signs.
  return [text, text.replace(/(?<=[-/._@])\n/g, "")].some((variant) =>
    variant.split(/[\s<>()[\],;|·"]+/).some((token) => bareAddress(token) === bareAddress(normalizeText(address))),
  );
}

/** Whether whole lines of a CV have the phone number, compared by digits. Dates are not a phone. */
export function hasPhone(lines: string, phone: string): boolean {
  const digits = (text: string): string => text.replace(/\D/g, "");
  const wanted = digits(phone);
  const year = String.raw`(?:\d{1,2}[./-]){0,2}(?:19|20)\d{2}`;
  const dates = new RegExp(String.raw`^(?:${year}|(?:19|20)\d{2}(?:[./-]\d{1,2}){1,2})(?:\s*-\s*(?:${year}|(?:19|20)\d{2}(?:[./-]\d{1,2}){1,2}))?$`);
  return [...normalizeText(lines).matchAll(/(?<![\p{L}\p{N}])\+?\(?\d[\d ()./-]*\d(?![\p{L}\p{N}])/gu)].some(
    ([token]) => wanted.length >= 5 && digits(token) === wanted && !dates.test(token),
  );
}

const LANGUAGE_CODES =
  "af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn ko ky lb lt lv mk ml mn mr ms mt my nb ne nl no pa pl ps pt ro ru si sk sl so sq sr sv sw ta te th tl tr uk ur uz vi zh zu".split(" ");
const LOCALES = "en de fr es it pt nl pl cs sk da nb sv fi hu ro tr bg ru uk".split(" ");

/** The names of each language in the locales, lower case. */
const LANGUAGES = new Map<string, string>();
for (const locale of LOCALES) {
  const names = new Intl.DisplayNames([locale], { type: "language", fallback: "none" });
  for (const code of LANGUAGE_CODES) {
    const name = names.of(code)?.normalize("NFKC").toLowerCase();
    if (name && !LANGUAGES.has(name)) LANGUAGES.set(name, code);
  }
}
for (const [name, code] of [["mandarin", "zh"], ["farsi", "fa"], ["norwegian", "nb"]] as const) LANGUAGES.set(name, code);
const LANGUAGE = new RegExp(
  `(?<!${WORD})(?:${[...LANGUAGES.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|")})(?!${WORD})`,
  "giu",
);

const NATIVE =
  /(?<!\b(?:non|near|nearly|semi|almost|not)[\s-]?)(?:native|äidinkiel|modersmål|morsmål|anyanyelv|ana dil|matern[ăe]|mateřsk|mother tongue|first language|bilingual|muttersprach|langue maternelle|maternelle|nativ[eoa]|matern[oa]|madrelingua|moedertaal|ojczyst|родной|рідна)/iu;
const CEFR = /(?<![\p{L}\p{N}])[ABC][12](?![\p{L}\p{N}])/giu;

/** A level right before a language: "Native English speaker", "C1 English". It starts its part of the list. */
const LEVEL_BEFORE = new RegExp(`(?:^|[,;.|·(&\\n]|(?<!${WORD})(?:and|und|et|y|e|и|og|och|ja))\\s*((?:${CEFR.source}|(?:${NATIVE.source})\\p{L}*)\\s+(?:in\\s+|level\\s+)?)$`, "iu");

const levelsIn = (text: string): string[] => [
  ...(text.match(CEFR) ?? []).map((level) => level.toUpperCase()),
  ...(NATIVE.test(text) ? ["native"] : []),
];

/**
 * The levels the quotes give to a language: right before its name, or else between it and the next language. null when the
 * quotes do not name the language at all.
 */
export function languageLevels(cv: CvText, quotes: Span[], name: string): string[] | null {
  const wanted = LANGUAGES.get(name.toLowerCase());
  const named = [...cv.text.matchAll(LANGUAGE)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    code: LANGUAGES.get(match[0].toLowerCase()),
  }));
  // A language the list does not have is found by the name the agent gives.
  const own = wanted === undefined ? cv.find(name, { ignoreCase: true }) : named.filter(({ code }) => code === wanted);
  const shown = own.filter((span) => inside(span, quotes));
  if (shown.length === 0) return null;
  const before = (position: number): string => LEVEL_BEFORE.exec(cv.text.slice(Math.max(0, position - 60), position))?.[1] ?? "";
  return shown.flatMap(({ start, end }) => {
    const own = before(start);
    if (own !== "") return quotes.some((quote) => quote.start <= start - own.length && quote.end >= end) ? levelsIn(own) : [];
    const next = named.find((other) => other.start >= end)?.start;
    // A level right before the next language is of that one.
    const after = { start: end, end: Math.min(next === undefined ? cv.text.length : next - before(next).length, end + 100) };
    const text = quotes
      .filter((quote) => overlaps(quote, after))
      .map((quote) => cv.slice({ start: Math.max(quote.start, after.start), end: Math.min(quote.end, after.end) }))
      .join("\n");
    return levelsIn(text);
  });
}

/** Skills whose name is also an ordinary word, as the skill is written. They match only in this case. */
const ORDINARY_WORDS = new Map(
  "Access Ant Assembly Astro Basic Bash Bun Chef Dart Echo Ember Excel Express Flask Flow Flux Gin Go Grunt Gulp Hive Jest Julia Make Mercury Neon Nest Notion Oracle Parcel Pig Puppet React Realm Ruby Rust Salt Scheme Scratch Segment Shell Sketch Slack Spark Spring Storm Svelte Swift Teams Unity Vault Word Zig"
    .split(" ")
    .map((word) => [word.toLowerCase(), word]),
);

/** Whether a text names a skill. "Go" is not in "go live", but it is in the list "python, go, sql". */
export function namesSkill(text: string, skill: string): boolean {
  const ordinary = ORDINARY_WORDS.get(skill.toLowerCase());
  if (ordinary === undefined && skill.length > 2) return contains(text, skill, { ignoreCase: true });
  return contains(text, ordinary ?? skill) || inList(text, skill);
}

/** Whether a skill is an entry of a list, with a comma or another sign of a list on one side and none missing on the other. */
export function inList(text: string, skill: string): boolean {
  const entry = escapeRegExp(normalizeText(skill));
  const [before, after] = [String.raw`[,;:|/(·]\s*`, String.raw`\s*[,;|/)·]`];
  return new RegExp(`${before}${entry}(?=${after}|\\.?(?:\\n|$))|(?:^|\\n)${entry}(?=${after})`, "iu").test(normalizeText(text));
}

/** The text of the sentence before a span, back over the breaks of lines. */
export function isNegated(cv: CvText, span: Span): boolean {
  const before = cv.text.slice(Math.max(0, span.start - 80), span.start).split(/[.;:!?]\s|\n\n/).at(-1) ?? "";
  return /(?<!\p{L})(?:not|no|never|without|neither|nor|nicht|kein\p{L}*|ohne|не|нет|без|cannot|\p{L}+n't)(?!\p{L})/iu.test(before);
}

const WORK_FORMATS = {
  remote: /remote|remoto|distributed|home[ -]?office|t[ée]l[ée]travail|work from home|удал[её]н|віддален|zdaln|etätyö/iu,
  hybrid: /h[iyí]br[iy]d|híbrido|ibrido|гибрид|гібрид|hybridi/iu,
  on_site: /on[ -]?site|in[ -]office|office|vor ort|b[üu]ro|pr[ée]sentiel|presencial|in sede|офис|офіс|stacjonarn|toimisto/iu,
};

/** Whether a quote has a word for the work format. */
export const namesWorkFormat = (quote: string, format: keyof typeof WORK_FORMATS): boolean => WORK_FORMATS[format].test(quote);
