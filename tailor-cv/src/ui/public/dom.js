// DOM helpers. Data only ever enters the page as text or as an attribute, never as HTML.

/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {string} [className]
 * @param {(Node | string | null)[]} children
 * @returns {HTMLElementTagNameMap[T]}
 */
export function el(tag, className = "", ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children.filter((child) => child !== null));
  return element;
}

/**
 * An element of the static page by id.
 * @template {HTMLElement} [T=HTMLElement]
 * @param {string} id
 * @returns {T}
 */
export function byId(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No element #${id}`);
  return /** @type {T} */ (element);
}

/**
 * A link to a page of another site; plain text without an address.
 * @param {string} text
 * @param {string | null} url
 */
export function externalLink(text, url) {
  if (!url) return el("span", "", text);
  const anchor = el("a", "", text);
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

/**
 * @param {string} text
 * @param {string} tone good, warn, bad or ""
 */
export const badge = (text, tone = "") => el("span", `badge ${tone}`, text);
