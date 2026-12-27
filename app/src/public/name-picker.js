// A field to choose several countries or languages by name: a text field with suggestions, and the chosen ones as buttons
// that remove them.
import { byId, el } from "./dom.js";
import { parseNames } from "./search-view.js";

/** @import { Named } from "./search-view.js" */

/**
 * @typedef {object} NamePicker
 * @property {(known: Named[]) => void} offer Sets the names to choose from.
 * @property {(codes: string[]) => void} set
 * @property {() => string[]} codes
 * @property {(codes: string[]) => void} add
 * @property {() => boolean} commit Takes what is typed and not added yet; false when it has an unknown name.
 */

/**
 * The elements are `#<id>`, `#<id>-add`, `#<id>-list`, `#<id>-chosen` and `#<id>-problem` of the page.
 * @param {string} id
 * @param {string} what for example "country"
 * @returns {NamePicker}
 */
export function namePicker(id, what) {
  /** @type {HTMLInputElement} */
  const input = byId(id);
  const problem = byId(`${id}-problem`);
  /** @type {Named[]} */
  let known = [];
  /** @type {string[]} */
  let chosen = [];

  function draw() {
    const named = chosen.map((code) => ({ code, name: known.find((entry) => entry.code === code)?.name ?? code })).sort((a, b) => a.name.localeCompare(b.name, "en"));
    byId(`${id}-chosen`).replaceChildren(
      ...named.map(({ code, name }) => el("li", "", removeButton(`${name} ×`, `Remove ${name}`, () => chosen.filter((other) => other !== code)))),
      ...(chosen.length > 3 ? [el("li", "", removeButton("Clear all", `Remove every ${what}`, () => []))] : []),
    );
  }

  /** @param {string} text @param {string} label @param {() => string[]} rest */
  function removeButton(text, label, rest) {
    const button = el("button", "", text);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => {
      chosen = rest();
      draw();
      input.focus();
    });
    return button;
  }

  /** @param {string} text */
  function complain(text) {
    problem.textContent = text;
    problem.hidden = text === "";
    input.setAttribute("aria-invalid", String(text !== ""));
  }

  /** @type {NamePicker} */
  const picker = {
    offer(names) {
      known = names;
      byId(`${id}-list`).replaceChildren(
        ...names.map(({ name }) => {
          const option = el("option");
          option.value = name;
          return option;
        }),
      );
      draw();
    },
    set(codes) {
      chosen = codes;
      input.value = "";
      complain("");
      draw();
    },
    codes: () => chosen,
    add(codes) {
      chosen = [...new Set([...chosen, ...codes])];
      draw();
    },
    commit() {
      const { codes, unknown } = parseNames(input.value, known);
      picker.add(codes);
      input.value = unknown.join(", ");
      complain(unknown.length > 0 ? `No ${what} has the name ${unknown.map((name) => `“${name}”`).join(", ")}. Choose one from the list.` : "");
      return unknown.length === 0;
    },
  };

  byId(`${id}-add`).addEventListener("click", () => {
    picker.commit();
    input.focus();
  });
  input.addEventListener("keydown", (event) => {
    // The form is not sent from here: the user is still choosing.
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    picker.commit();
  });
  input.addEventListener("input", (event) => {
    complain("");
    // A choice from the list, not a name that is still being typed: "Niger" is the start of "Nigeria".
    if (!(event instanceof InputEvent) || event.inputType === "insertReplacementText") picker.commit();
  });
  return picker;
}
