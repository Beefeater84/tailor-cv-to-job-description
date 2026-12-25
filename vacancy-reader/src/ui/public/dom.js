// DOM helpers shared by the pages. Data only ever enters the page as text or as an attribute, never as HTML.

/** @import { RunState } from "../runs.ts" */

const POLL_MS = 2000;

/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {string} [className]
 * @param {(Node | string)[]} children
 * @returns {HTMLElementTagNameMap[T]}
 */
export function el(tag, className = "", ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/**
 * An element of the static page by id.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function byId(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No element #${id}`);
  return element;
}

/**
 * Sets the text only when it differs, so an unchanged node (and a selection in it) is left alone.
 * @param {HTMLElement} element
 * @param {string} text
 */
export function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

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

/** A link to a third-party page. */
export function externalLink(className = "") {
  const anchor = el("a", className);
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

/**
 * Makes the children of `parent` match `items` by key: existing elements are updated in place, and only new or
 * moved ones are inserted, so scroll and focus survive.
 * @template T
 * @template {HTMLElement} E
 * @param {HTMLElement} parent
 * @param {T[]} items
 * @param {(item: T) => string} keyOf
 * @param {(item: T) => E} create
 * @param {(element: E, item: T) => void} update
 */
export function reconcile(parent, items, keyOf, create, update) {
  const keys = new Set(items.map(keyOf));
  /** @type {Map<string, E>} */
  const existing = new Map();
  for (const child of /** @type {E[]} */ ([...parent.children])) {
    const key = child.dataset.key ?? "";
    if (keys.has(key)) existing.set(key, child);
    else child.remove();
  }
  items.forEach((item, index) => {
    const key = keyOf(item);
    const element = existing.get(key) ?? create(item);
    element.dataset.key = key;
    update(element, item);
    const current = parent.children[index] ?? null;
    if (current !== element) parent.insertBefore(element, current);
  });
}

/**
 * Runs a render and gives the focus back when the render had to move the focused element.
 * @param {() => void} render
 */
export function keepFocus(render) {
  const focused = document.activeElement;
  render();
  if (focused instanceof HTMLElement && focused !== document.activeElement && focused.isConnected) {
    focused.focus({ preventScroll: true });
  }
}

/**
 * Loads a JSON endpoint now and every 2 seconds, and calls `onData` only when the answer has changed.
 * A hidden tab does not ask; it asks at once when it is shown again.
 * @param {string} url
 * @param {(data: any) => void} onData
 */
export function poll(url, onData) {
  const connection = byId("connection");
  let last = "";
  let loading = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  async function load() {
    if (loading) return;
    loading = true;
    clearTimeout(timer);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const body = await response.text();
      if (response.status === 404) throw new Error("This run no longer exists.");
      if (!response.ok) throw new Error(`The server answered ${response.status}. Trying again…`);
      if (body !== last) {
        onData(JSON.parse(body));
        last = body;
      }
      setText(connection, "");
    } catch (error) {
      const lost = error instanceof TypeError || error instanceof DOMException;
      const message = error instanceof Error ? error.message : String(error);
      setText(connection, lost ? "No connection to the server, the data may be old. Trying again…" : message);
    } finally {
      loading = false;
      if (!document.hidden) timer = setTimeout(load, POLL_MS);
    }
  }

  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (!document.hidden) void load();
  });
  void load();
}
