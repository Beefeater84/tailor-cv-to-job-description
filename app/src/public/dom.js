// DOM helpers shared by the pages. Data only ever enters the page as text or as an attribute, never as HTML.

const POLL_MS = 2000;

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
 * Sets the text only when it differs, so an unchanged node (and a selection in it) is left alone.
 * @param {HTMLElement} element
 * @param {string} text
 */
export function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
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
