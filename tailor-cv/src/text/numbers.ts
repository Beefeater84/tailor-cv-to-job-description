// The numbers of a text, written in digits or in words. Knows nothing of what the text is for.

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };

/** A number in a text: as it is written, and the values it may stand for ("40k" is 40000, "5m" is 5 or 5000000). */
export interface FoundNumber {
  text: string;
  values: number[];
}

/**
 * The numbers of a text written in digits. "40,000", "40 000" and "40000" are one number. A digit that belongs to a
 * name ("B2B", "S3", "ES2022", "2FA") is none; with a unit behind it, known or not ("900rps"), it is an amount.
 */
export function numbersIn(text: string): FoundNumber[] {
  const pattern = /(?:(?<![\p{L}\d.,_])|(?<=(?<![\p{L}\d])[x×])(?!(?:86|64|32)(?!\d)))(\d{1,3}(?:[,.'\u00a0\u202f ]\d{3})+(?![\d])|\d+)(?:([.,])(\d+))?(?:(\+?)[ \u00a0-]?(k|m|mn|b|bn|thousand|million|billion)(?![\p{L}\d]))?/giu;
  return [...text.matchAll(pattern)].flatMap(([whole, digits = "", , fraction, , scale], n, all) => {
    const start = all[n]?.index ?? 0;
    const behind = text.slice(start + whole.length);
    const money = /[$€£]\s?$/.test(text.slice(0, start));
    // One digit and a name: "3D", "5G", "2FA", "5xx", "1Password". Everything else is an amount: "4GB", "5FTE", "3GHz".
    if (!money && !scale && !fraction && /^\d$/.test(digits) && /^(?:(?:D|G|FA|xx)(?![\p{L}\d])|(?![KMGT]bps)\p{Lu}\p{Ll}{2,})/u.test(behind)) return [];
    const base = Number(`${digits.replace(/\D/g, "")}${fraction ? `.${fraction}` : ""}`);
    const factor = SCALE[(scale ?? "").toLowerCase()] ?? 1;
    // "1.234" may be a fraction or a thousand, "5m" minutes, metres or millions: both readings are kept.
    const others = [...(/^\d{1,3}\.\d{3}$/.test(digits) ? [Number(digits) * factor] : []), ...(scale === "m" && !money ? [base] : [])];
    return [{ text: whole.trim(), values: [...others, base * factor] }];
  });
}

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const UNITS = new Map([...SMALL.map((word, i) => [word, i] as const), ...TENS.map((word, i) => [word, 20 + 10 * i] as const)]);
const FACTORS = new Map([["dozen", 12], ["hundred", 100], ["thousand", 1e3], ["million", 1e6], ["billion", 1e9]]);
/** Other words for an amount, with the share they mean: "doubled" is 2x and +100%. */
const OTHERS = new Map(
  ([
    [["half", "halved", "halving"], [0.5, 50, 2]],
    [["twice", "double", "doubled", "doubling"], [2, 100]],
    [["triple", "tripled", "tripling", "thrice"], [3, 200]],
    [["quadrupled"], [4, 300]],
  ] as [string[], number[]][]).flatMap(([words, values]) => words.map((word) => [word, values] as const)),
);

const SEPARATE = new RegExp(`(?<!\\p{L})(${TENS.join("|")})\\s+(?=(?:${SMALL.slice(1, 10).join("|")})-\\p{L}|(?:${ORDINALS.join("|")})(?!\\p{L}))`, "gu");

/** The numbers written in words: "twenty-five", "two million", "a hundred", "third", "doubled". */
function numberWords(text: string): number[] {
  const found: number[] = [];
  // `total` holds what a thousand or more has closed, `part` the number below it.
  let total = 0;
  let part: number | null = null;
  const close = (): void => {
    if (part !== null || total > 0) found.push(total + (part ?? 0));
    total = 0;
    part = null;
  };
  const plain = text
    .toLowerCase()
    // "thirty six-person teams" are thirty teams of six; "thirty-six-person" is one number.
    .replace(SEPARATE, "$1 | ")
    .replace(/(?<!\p{L})and a half(?!\p{L})/gu, "andahalf")
    // "5 million", "40+ thousand": already read with the digits.
    .replace(/(\d\+?[\s-]*)(?:hundred|thousand|million|billion)(?!\p{L})/gu, "$1 | ");
  for (const word of plain.match(/\p{L}+|\d+|[^\p{L}\d\s-]/gu) ?? []) {
    const unit = UNITS.get(word);
    const factor = FACTORS.get(word) ?? FACTORS.get(word.replace(/s$/, ""));
    if (unit !== undefined) {
      const free: boolean = part === null || (part % 100 === 0 && part > 0) || (unit < 10 && unit > 0 && part % 100 >= 20 && part % 10 === 0);
      if (!free) close();
      part = (part ?? 0) + unit;
    } else if (factor !== undefined && !(word.endsWith("s") && part === null)) {
      // "2 million" is read with its digits, "a million" is one.
      if (factor >= 1e3) {
        total += (part ?? 1) * factor;
        part = null;
      } else part = (part ?? 1) * factor;
    } else if (word === "andahalf" && part !== null) {
      part += 0.5;
    } else if (part !== null && part % 100 >= 20 && part % 10 === 0 && ORDINALS.slice(0, 9).includes(word)) {
      part += ORDINALS.indexOf(word) + 1;
      close();
    } else if (word !== "and" || (part === null && total === 0)) {
      close();
      const ordinal = ORDINALS.indexOf(word);
      if (ordinal >= 0) found.push(ordinal + 1);
      found.push(...(OTHERS.get(word) ?? []));
    }
  }
  close();
  return found;
}

/** Every number a source text gives, in digits or in words. */
export function sourceNumbers(texts: string[]): Set<number> {
  const found = new Set<number>();
  for (const text of texts) {
    // Dates: "2023-04" is a year and a month.
    for (const { values } of numbersIn(text.replace(/(?<=\d)[-–—/](?=\d)/g, " | "))) values.forEach((value) => found.add(value));
    numberWords(text).forEach((value) => found.add(value));
  }
  return found;
}
