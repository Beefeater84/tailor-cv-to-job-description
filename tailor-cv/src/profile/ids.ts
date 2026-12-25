// Ids of the profile units, made from the text of the source so that the same file always gives the same ids.

/** Lowercase letters, digits and hyphens, at most `words` words; "item" when nothing is left. */
export function slugify(text: string, words = 8): string {
  const slug = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    // "C++" and "C#" are not "C"; "100+" and "#1" are just numbers.
    .replace(/(?<=[a-z+])\+/g, " plus ")
    .replace(/(?<=[a-z])#/g, " sharp ")
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "")
    .slice(0, words)
    .join("-");
  return slug || "item";
}

/** Gives out unique ids: the second use of the same id gets "-2", and so on. */
export class IdAllocator {
  readonly #used: Set<string>;

  /** `used`: ids that are taken already. */
  constructor(used: Iterable<string> = []) {
    this.#used = new Set(used);
  }

  next(prefix: string, slug: string): string {
    const base = `${prefix}-${slug}`;
    let id = base;
    for (let n = 2; this.#used.has(id); n++) id = `${base}-${n}`;
    this.#used.add(id);
    return id;
  }
}
