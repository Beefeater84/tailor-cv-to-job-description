// Turns contacts and links of the CV into safe link targets. Null means: print the text without a link.
const PROTOCOLS = new Set(["http:", "https:"]);

/** The target of a web address; null for any other scheme or a text that is not an address. */
export function webHref(url: string): string | null {
  const parsed = URL.parse(url.trim());
  return parsed && PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
}

/** An address without the parts that only take space: "https://www.example.com/a/" is printed as "example.com/a". */
export function shortUrl(url: string): string {
  if (webHref(url) === null) return url;
  return url.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
}

/** A mailto link; null when the text could add headers or a second address. */
export function mailHref(email: string): string | null {
  return /^[^\s@?&#%,;:<>"]+@[^\s@?&#%,;:<>"]+$/.test(email.trim()) ? `mailto:${email.trim()}` : null;
}

export function phoneHref(phone: string): string | null {
  if (!/^\+?[\d\s().\-/]+$/.test(phone.trim())) return null;
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
