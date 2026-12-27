// Whether two texts of one company and title are the same opening. The words they share in the same order say how alike
// they are. A company also puts the same paragraphs about itself into all its texts, which makes different openings
// alike: in between, only the paragraphs decide that no text with another title has.
import { words } from "../contract/index.ts";
import { cleanCharacters } from "./markdown.ts";
import type { RawText } from "./source.ts";

/** Texts less alike than this are different openings. */
export const ALIKE = 0.7;

/** Texts at least this alike are one opening: they differ in a city, a salary or a language. */
export const SURELY_ALIKE = 0.9;

/** Different openings each say at least this many words about the role that the other does not. */
const WORDS_OF_ITS_OWN = 30;

/** Enough for any real vacancy; the rest of a longer text is not compared. */
const MAX_WORDS = 2000;

/** The words of a text, prepared once and compared with many. */
export interface TextWords {
  list: string[];
  counts: Map<string, number>;
  /** For each word, the positions it has in `list`, one bit each. Made when first needed. */
  positions: Map<string, Uint32Array> | null;
}

/** The address of a link is not text: one source gives links and another does not. */
function withoutAddresses(markdown: string): string {
  // The length is limited, so that a text of nothing but "](" is still read in a moment.
  return markdown.replace(/\]\([^)\s]{0,500}\)/g, "]");
}

export function textWords(markdown: string): TextWords {
  return prepare(words(withoutAddresses(markdown)));
}

function prepare(all: string[]): TextWords {
  const list = all.slice(0, MAX_WORDS);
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

/** Fewer words can stand in a longer text by chance. */
const WORDS_OF_A_PART = 50;

/** Whether nearly all of the shorter text stands in the longer one: one site gives the whole page, another only a part. */
export function isPartOf(a: TextWords, b: TextWords): boolean {
  const shorter = Math.min(a.list.length, b.list.length);
  return shorter >= WORDS_OF_A_PART && commonWords(a, b) >= shorter * SURELY_ALIKE && commonInOrder(a, b) >= shorter * SURELY_ALIKE;
}

const BLOCK_TAG = /<\/?(?:address|article|blockquote|br|dd|div|dl|dt|footer|h[1-6]|header|hr|li|ol|p|pre|section|table|tbody|td|th|thead|tr|ul)\b[^<>]*>/gi;

function decodeNumber(_: string, hex: string | undefined, decimal: string): string {
  const code = hex ? parseInt(hex, 16) : Number(decimal);
  return code <= 0x10ffff ? String.fromCodePoint(code) : " ";
}

/** The lines of a page. Reading them takes a small part of the time that Markdown takes; only their words are compared. */
function htmlLines(html: string): string {
  return html
    .replace(/\s+/g, " ")
    .replace(BLOCK_TAG, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, decodeNumber)
    // The named ones in real texts are punctuation, which is no part of a word.
    .replace(/&[a-z]{2,10};/gi, " ");
}

/** The words of each paragraph and list item, the same for HTML, plain text and Markdown. */
export function paragraphsOf({ format, value }: RawText): string[] {
  const lines = cleanCharacters(format === "html" ? htmlLines(value) : withoutAddresses(value)).split("\n");
  return lines.flatMap((line) => words(line.replace(/^\s*\d{1,3}\\?[.)]\s+/, "")).join(" ") || []);
}

/** A text prepared for `sameOpening`. */
export interface OpeningText {
  words: TextWords;
  paragraphs: string[];
}

export function openingText(markdown: string): OpeningText {
  return { words: textWords(markdown), paragraphs: paragraphsOf({ format: "text", value: markdown }) };
}

/**
 * How alike two texts of one company and title are when they are the same opening; 0 when they are not. `isShared` says
 * whether a paragraph also stands in texts of the company with other titles.
 */
export function sameOpening(a: OpeningText, b: OpeningText, isShared: (paragraph: string) => boolean): number {
  const alike = likeness(a.words, b.words);
  if (alike < ALIKE) return 0;
  if (alike >= SURELY_ALIKE) return alike;
  const [ownA, ownB] = [a, b].map(({ paragraphs }) => prepare(paragraphs.filter((text) => !isShared(text)).flatMap((text) => text.split(" ")))) as [TextWords, TextWords];
  const common = commonInOrder(ownA, ownB);
  const [lengthA, lengthB] = [ownA.list.length, ownB.list.length];
  const isAnother = Math.min(lengthA, lengthB) - common >= WORDS_OF_ITS_OWN && (2 * common) / (lengthA + lengthB) < ALIKE;
  return isAnother ? 0 : alike;
}
