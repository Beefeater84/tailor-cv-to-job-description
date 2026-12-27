// The id of a found vacancy, made from its company and title.
import { createHash } from "node:crypto";

/** Lowercase Latin letters, digits and single hyphens; "" when nothing of the text is left. */
function slug(text: string, maxLength: number): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, maxLength)
    .replace(/-$/, "");
}

/**
 * A stable id, safe as a folder name. The city, the source and the URL are not part of it, so one role in several
 * cities has one id. Case and spacing do not matter. The hash keeps apart names that give the same readable part.
 */
export function foundVacancyId(company: string, title: string): string {
  const names = [company, title].map((name) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim());
  const hash = createHash("sha256").update(JSON.stringify(names)).digest("hex").slice(0, 10);
  const readable = slug(names.join(" "), 60);
  return readable ? `${readable}-${hash}` : hash;
}
