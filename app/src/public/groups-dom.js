// What the parts of the groups page share: drawing without losing the focus, questions to the server, and forms.
import { byId, el } from "./dom.js";

/** The group of the address; "" for none. It may still be loading, or not exist. Ids have no other characters. */
export const chosen = /^\/groups\/([a-z0-9-]+)$/.exec(location.pathname)?.[1] ?? "";

/** What was drawn last by section, so that an unchanged one is left alone. @type {Map<string, string>} */
const drawn = new Map();
/** Keys of the lists the user has opened. @type {Set<string>} */
const opened = new Set();

/** @template {HTMLElement} E @param {E} element @param {string} key */
export function keyed(element, key) {
  element.dataset.key = key;
  return element;
}

/**
 * Draws a section when its data has changed, and gives the focus back to the element with the same key, or to
 * `fallback` when that is gone.
 * @param {string} section
 * @param {unknown} data
 * @param {() => void} draw
 * @param {string} [fallback]
 */
export function redraw(section, data, draw, fallback = "name") {
  const now = JSON.stringify(data);
  if (drawn.get(section) === now) return;
  const focused = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const key = focused?.dataset.key;
  draw();
  drawn.set(section, now);
  if (!focused || (focused.isConnected && focused.checkVisibility())) return;
  const same = key ? /** @type {HTMLElement | null} */ (document.querySelector(`[data-key="${CSS.escape(key)}"]`)) : null;
  (same ?? byId(fallback)).focus({ preventScroll: true });
}

/**
 * A list that stays open when it is drawn again.
 * @param {string} key
 * @param {string} className
 * @param {HTMLElement} summary
 * @param {(Node | string | null)[]} content
 */
export function openable(key, className, summary, ...content) {
  const details = el("details", className, keyed(summary, key), ...content);
  details.open = opened.has(key);
  details.addEventListener("toggle", () => void (details.open ? opened.add(key) : opened.delete(key)));
  return details;
}

/** The same text is not written again: a screen reader would say it again. @param {string} text @param {string} [id] */
export function say(text, id = "message") {
  const message = byId(id);
  if (message.textContent === text) return;
  message.textContent = text;
  message.hidden = text === "";
}

/**
 * @param {string} path
 * @param {unknown} [body] A question without it changes nothing.
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export async function ask(path, body, timeoutMs = 30_000) {
  const response = await fetch(path, {
    signal: AbortSignal.timeout(timeoutMs),
    ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.error), { code: response.status, details: answer });
  return answer;
}

/** @param {unknown} error */
export const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/** Loads the page data again; set by the page. @type {() => Promise<void>} */
let reload = async () => {};
/** @param {() => Promise<void>} load */
export const onChange = (load) => void (reload = load);

/**
 * Makes a change and shows its result at once.
 * @param {() => Promise<unknown>} change
 */
export async function act(change) {
  say("");
  try {
    await change();
  } catch (error) {
    say(messageOf(error));
  }
  await reload();
}

/**
 * A form that is sent by script; its buttons rest meanwhile, so that a double click does nothing twice.
 * @param {string} id
 * @param {() => Promise<unknown>} send
 */
export function onSubmit(id, send) {
  /** @type {HTMLFormElement} */
  const form = byId(id);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void busy([...form.querySelectorAll("button")], send);
  });
}

/** @param {HTMLButtonElement[]} buttons @param {() => Promise<unknown>} send */
export async function busy(buttons, send) {
  // Not `disabled`: that would take the focus from the button.
  if (buttons.some((button) => button.getAttribute("aria-disabled") === "true")) return;
  for (const button of buttons) button.setAttribute("aria-disabled", "true");
  await act(send);
  for (const button of buttons) button.removeAttribute("aria-disabled");
}

/** @param {string} id */
export const field = (id) => /** @type {HTMLInputElement} */ (byId(id));
