// How names and texts are compared: by words, in any case, without accents and punctuation.

/** Letters that Unicode does not decompose into a letter and an accent. */
const PLAIN_LETTERS: Record<string, string> = { ł: "l", ø: "o", æ: "ae", œ: "oe", ß: "ss", đ: "d", ð: "d", þ: "th", ı: "i" };

/** Lowercase, with accents removed. "U.S." and "B.V." become "us" and "bv". */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[łøæœßđðþı]/g, (letter) => PLAIN_LETTERS[letter] ?? letter)
    .replace(/(?<!\p{L})(?:\p{L}\.){2,}/gu, (letters) => letters.replaceAll(".", ""));
}

/** The words of a text in their order. "C++" and "C#" are words of their own. */
export function words(text: string): string[] {
  return fold(text).match(/[\p{L}\p{N}]+(?:\+\+|#)?/gu) ?? [];
}

/** One code for one language: Norwegian has a code for the language and one for each way to write it. */
export function languageKey(code: string): string {
  return code === "nb" || code === "nn" ? "no" : code;
}

const LEGAL_FORMS = new Set(
  ("ab ag aps as asa bv co company corp corporation eg gmbh inc incorporated kft kg kk lda limited llc llp lp ltd mbh nv oo oy oyj plc pte pty sa sarl sas " +
    "se sl sp spa spzoo srl sro ug z zoo").split(" "),
);

/** The words of a company name without the legal form at its end: "Acorn GmbH & Co. KG" is "acorn". */
export function companyKey(name: string): string {
  const parts = words(name);
  while (parts.length > 1 && LEGAL_FORMS.has(parts.at(-1)!)) parts.pop();
  return parts.length > 0 ? parts.join(" ") : name.trim();
}

const GENDER_MARKS = new Set("m w f d x h v k n i nb div".split(" "));

/** The words of a title without a mark such as "(m/w/d)" or "(all genders)". */
function titleKey(title: string): string {
  const parts = words(title);
  const kept: string[] = [];
  for (let i = 0; i < parts.length; ) {
    let end = i;
    while (end < parts.length && GENDER_MARKS.has(parts[end]!)) end++;
    if (end - i >= 2) i = end;
    else if (parts[i] === "all" && /^genders?$/.test(parts[i + 1] ?? "")) i += 2;
    else kept.push(parts[i++]!);
  }
  return kept.length > 0 ? kept.join(" ") : title.trim().toLowerCase();
}

/** The same for every way to write one company and title. Two openings can still share it: their texts tell. */
export function vacancyKey(company: string, title: string): string {
  return JSON.stringify([companyKey(company), titleKey(title)]);
}
