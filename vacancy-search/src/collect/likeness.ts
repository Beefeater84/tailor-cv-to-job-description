// How alike two vacancy texts are: the share of words they have in common, in the same order.
import { words } from "../contract/index.ts";

/** Texts at least this alike are one vacancy. Copies of one text gave 0.83 or more, different openings 0.55 or less. */
export const ALIKE = 0.7;

/** Enough for any real vacancy; the rest of a longer text is not compared. */
const MAX_WORDS = 2000;

/** The words of a text, prepared once and compared with many. */
export interface TextWords {
  list: string[];
  counts: Map<string, number>;
  /** For each word, the positions it has in `list`, one bit each. Made when first needed. */
  positions: Map<string, Uint32Array> | null;
}

export function textWords(markdown: string): TextWords {
  // The address of a link is not text: one source gives links and another does not. The length is limited, so that a
  // text of nothing but "](" is still read in a moment.
  const list = words(markdown.replace(/\]\([^)\s]{0,500}\)/g, "]")).slice(0, MAX_WORDS);
  const counts = new Map<string, number>();
  for (const word of list) counts.set(word, (counts.get(word) ?? 0) + 1);
  return { list, counts, positions: null };
}

/** The words two texts share in any order. Never less than those in the same order, and much faster to count. */
function commonWords(a: TextWords, b: TextWords): number {
  let common = 0;
  for (const [word, count] of a.counts) common += Math.min(count, b.counts.get(word) ?? 0);
  return common;
}

function positionsOf(text: TextWords): Map<string, Uint32Array> {
  if (text.positions) return text.positions;
  const positions = new Map<string, Uint32Array>();
  const size = Math.ceil(text.list.length / 32);
  text.list.forEach((word, i) => {
    let bits = positions.get(word);
    if (!bits) positions.set(word, (bits = new Uint32Array(size)));
    bits[i >>> 5]! |= 1 << (i & 31);
  });
  return (text.positions = positions);
}

/**
 * The length of the longest common subsequence of words, 32 positions at a time (the bit-parallel algorithm of Hyyrö):
 * two texts of 1000 words take a fraction of a millisecond.
 */
function commonInOrder(a: TextWords, b: TextWords): number {
  const positions = positionsOf(a);
  // A zero bit is a word of `a` that is in the common sequence.
  const row = new Uint32Array(Math.ceil(a.list.length / 32)).fill(0xffffffff);
  for (const word of b.list) {
    const matches = positions.get(word);
    if (!matches) continue;
    let carry = 0;
    for (let i = 0; i < row.length; i++) {
      const before = row[i]!;
      const hits = (before & matches[i]!) >>> 0;
      const sum = before + hits + carry;
      carry = sum > 0xffffffff ? 1 : 0;
      row[i] = sum | (before & ~hits);
    }
  }
  let common = 0;
  for (let i = 0; i < a.list.length; i++) if (((row[i >>> 5]! >>> (i & 31)) & 1) === 0) common++;
  return common;
}

/** From 0 to 1; 0 when it is certainly below `ALIKE`. Two texts without any words are alike. */
export function likeness(a: TextWords, b: TextWords): number {
  const total = a.list.length + b.list.length;
  if (total === 0) return 1;
  if ((2 * commonWords(a, b)) / total < ALIKE) return 0;
  return (2 * commonInOrder(a, b)) / total;
}
