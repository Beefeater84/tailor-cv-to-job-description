// The runs page: all runs, grouped by site or flat, with filters kept in the URL.
import { byId, el, keepFocus, poll, reconcile, setText } from "./dom.js";
import { setStatus, setUrl, urlLink } from "./runs-dom.js";
import {
  countRuns,
  extractionLabel,
  filterRuns,
  formatDate,
  formatState,
  groupBySite,
  parseState,
  ruleLabel,
  runError,
  STATUSES,
} from "./runs-view.js";

/** @import { RunState, RunView } from "../../../vacancy-reader/src/run-view/index.ts" */

const results = byId("results");
const count = byId("count");
const empty = byId("empty");
const statusFilters = byId("statuses");
const noRule = /** @type {HTMLInputElement} */ (byId("no-rule"));
const viewInputs = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("input[name=view]"));

let state = parseState(location.search);
/** @type {RunView[] | null} */
let runs = null;

/** Signature of the run each row shows, to skip the rows that did not change. @type {WeakMap<HTMLElement, string>} */
const shown = new WeakMap();

function createRow() {
  const url = urlLink("url");
  const files = el("a", "files", "Files");
  return el(
    "li",
    "run",
    el("span", "badge"),
    el("div", "main", url, el("span", "site"), el("p", "error")),
    el("div", "extraction", el("span", "rule"), el("span", "method")),
    el("time"),
    files,
  );
}

/**
 * @param {HTMLElement} row
 * @param {RunView} run
 */
function updateRow(row, run) {
  const signature = JSON.stringify(run);
  if (shown.get(row) === signature) return;
  shown.set(row, signature);
  /** @param {string} selector */
  const part = (selector) => /** @type {HTMLElement} */ (row.querySelector(selector));

  setStatus(part(".badge"), run.status);
  setUrl(/** @type {HTMLAnchorElement} */ (part(".url")), run.url, run.link);
  setText(part(".site"), run.site);
  const error = runError(run);
  setText(part(".error"), error ?? "");
  part(".error").hidden = !error;
  setText(part(".rule"), ruleLabel(run));
  part(".rule").classList.toggle("missing", !run.hasRule);
  setText(part(".method"), extractionLabel(run));
  const time = /** @type {HTMLTimeElement} */ (part("time"));
  time.dateTime = run.createdAt;
  setText(time, formatDate(run.createdAt));
  const files = /** @type {HTMLAnchorElement} */ (part(".files"));
  files.href = `/runs/${encodeURIComponent(run.id)}`;
  files.setAttribute("aria-label", `Files of run ${run.id}`);
}

/**
 * @param {HTMLElement} list
 * @param {RunView[]} items
 */
function renderRows(list, items) {
  reconcile(list, items, (run) => run.id, createRow, updateRow);
}

/** @typedef {{ key: string, title: string | null, hasRule: boolean, runs: RunView[] }} Section */

/** @param {Section} section */
function createSection(section) {
  const list = el("ul", "runs");
  if (section.title === null) return el("section", "flat", list);
  const header = el("header", "", el("h2"), el("span", "rule"), el("span", "total"));
  return el("section", "group", header, list);
}

/**
 * @param {HTMLElement} element
 * @param {Section} section
 */
function updateSection(element, section) {
  if (section.title !== null) {
    setText(/** @type {HTMLElement} */ (element.querySelector("h2")), section.title);
    const rule = /** @type {HTMLElement} */ (element.querySelector("header .rule"));
    setText(rule, section.hasRule ? "Has rule" : "No rule");
    rule.classList.toggle("missing", !section.hasRule);
    setText(/** @type {HTMLElement} */ (element.querySelector(".total")), countRuns(section.runs.length));
  }
  renderRows(/** @type {HTMLElement} */ (element.querySelector(".runs")), section.runs);
}

function renderFilters() {
  noRule.checked = state.noRule;
  for (const input of viewInputs) input.checked = input.value === state.view;

  const all = runs ?? [];
  const countable = filterRuns(all, { ...state, statuses: [] });
  // The page-only status is offered only when it is needed.
  const offered = STATUSES.filter(
    (status) =>
      status !== "unreadable" || state.statuses.includes(status) || all.some((run) => run.status === status),
  );
  reconcile(
    statusFilters,
    offered,
    (status) => status,
    (status) => {
      const input = el("input");
      input.type = "checkbox";
      input.value = status;
      return el("label", "chip", input, el("span", "", status), el("span", "number"));
    },
    (label, status) => {
      const number = countable.filter((run) => run.status === status).length;
      /** @type {HTMLInputElement} */ (label.querySelector("input")).checked = state.statuses.includes(status);
      setText(/** @type {HTMLElement} */ (label.querySelector(".number")), runs ? String(number) : "");
      label.classList.toggle("none", number === 0);
    },
  );
}

function render() {
  renderFilters();
  if (!runs) return;
  const visible = filterRuns(runs, state);
  /** @type {Section[]} */
  const sections =
    state.view === "site"
      ? groupBySite(visible).map((group) => ({ ...group, key: `site:${group.site}`, title: group.site }))
      : visible.length > 0
        ? [{ key: "flat", title: null, hasRule: false, runs: visible }]
        : [];
  reconcile(results, sections, (section) => section.key, createSection, updateSection);

  const total = countRuns(runs.length);
  setText(count, visible.length === runs.length ? total : `${visible.length} of ${total}`);
  empty.hidden = visible.length > 0;
  const noRuns = "No runs yet. Start one in vacancy-reader/ with: npm run fetch -- <url>";
  setText(byId("empty-text"), runs.length === 0 ? noRuns : "No runs match the filters.");
  byId("clear").hidden = runs.length === 0;
}

/** @param {Partial<typeof state>} change */
function change(change) {
  state = { ...state, ...change };
  history.replaceState(null, "", `${location.pathname}${formatState(state)}`);
  keepFocus(render);
}

statusFilters.addEventListener("change", () => {
  const checked = [...statusFilters.querySelectorAll("input")].filter((input) => input.checked);
  change({ statuses: STATUSES.filter((status) => checked.some((input) => input.value === status)) });
});
// Sites without a rule are looked at site by site, so the filter opens the grouped view; it can be switched after.
noRule.addEventListener("change", () => change(noRule.checked ? { noRule: true, view: "site" } : { noRule: false }));
for (const input of viewInputs) {
  input.addEventListener("change", () => change({ view: input.value === "flat" ? "flat" : "site" }));
}
byId("clear").addEventListener("click", () => change({ statuses: [], noRule: false }));

render();
poll("/api/runs", (data) => {
  runs = data.runs;
  setText(byId("folder"), data.runsDir);
  keepFocus(render);
});
