// The site of a posting, as the vacancy contract names it.

/** The site key as the vacancy reader makes it: the host without `www.`, lowercased. Null when the URL has no usable host. */
export function siteOf(url: string): string | null {
  // The format `uri` allows ports and addresses that URL refuses, and hosts of dots only.
  if (!URL.canParse(url)) return null;
  const site = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  return /[\p{L}\p{N}]/u.test(site) ? site : null;
}
