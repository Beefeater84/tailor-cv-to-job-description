// DOM helpers of the two pages about runs.
import { el, setText } from "./dom.js";

/** @import { RunState } from "../../../vacancy-reader/src/run-view/index.ts" */

/**
 * @param {HTMLElement} badge
 * @param {RunState} status
 */
export function setStatus(badge, status) {
  badge.className = `badge status-${status}`;
  setText(badge, status);
}

/**
 * Shows the URL of a run, as a link only when the server marked it as http(s).
 * @param {HTMLAnchorElement} anchor
 * @param {string | null} url
 * @param {string | null} link
 */
export function setUrl(anchor, url, link) {
  setText(anchor, url ?? "URL unknown");
  if (link) anchor.href = link;
  else anchor.removeAttribute("href");
}

/** A link to a third-party page; `setUrl` gives it the address. */
export function urlLink(className = "") {
  const anchor = el("a", className);
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}
