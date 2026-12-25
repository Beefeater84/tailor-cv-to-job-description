// The numbers of a text, written in digits or in words. Knows nothing of what the text is for.

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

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
  const pattern = /(?:(?<![\p{L}\d.,_])|(?<=(?<![\p{L}\d])[x×])(?!(?:86|64|32)(?!\d)))(\d{1,3}(?:[,.'\u00a0\u202f ]\d{3})+(?![\d])|\d+)(?:([.,])(\d+))?(?:(\+?)[ \u00a0-]?(k|m|mn|bn|thousand|million|billion)(?![\p{L}\d]))?/giu;
  return [...text.matchAll(pattern)].flatMap(([whole, digits = "", , fraction, , scale], n, all) => {
    const start = all[n]?.index ?? 0;
    const behind = text.slice(start + whole.length);
    // "3D", "5G", "2FA", "1Password", "5xx": one digit and a name. "4GB", "6TB", "2X" are amounts.
    if (!scale && !fraction && /^\d$/.test(digits) && /^(?:\p{Lu}|xx)/u.test(behind) && !/^(?:X|H|S|MS|[KMGTP]i?B|USD|EUR|GBP)(?![\p{L}\d])/u.test(behind)) return [];
    const base = Number(`${digits.replace(/\D/g, "")}${fraction ? `.${fraction}` : ""}`);
    const factor = SCALE[(scale ?? "").toLowerCase()] ?? 1;
    // "1.234" may be a fraction or a thousand, "5m" minutes, metres or millions: both readings are kept.
    const others = [...(/^\d{1,3}\.\d{3}$/.test(digits) ? [Number(digits) * factor] : []), ...(scale === "m" && !/[$€£]\s?$/.test(text.slice(0, start)) ? [base] : [])];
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
  for (const word of text.toLowerCase().match(/\p{L}+|\d+|[^\p{L}\d\s-]/gu) ?? []) {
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
