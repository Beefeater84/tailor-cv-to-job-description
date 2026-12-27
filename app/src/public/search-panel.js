// The search of a group on the page: the filters as a form, the sources with their price and progress, earlier searches.
// Money is spent by one button only. It has the sum on it, and it goes away with the first click.
import { byId, el, externalLink, setText } from "./dom.js";
import { act, ask, busy, chosen, field, keyed, messageOf, openable, redraw, say } from "./groups-dom.js";
import { holdPlace } from "./found-list.js";
import { namePicker } from "./name-picker.js";
import { EU, LANGUAGES, costNote, filtersOf, filtersSummary, formOf, gapSentences, isGoing, isStarting, isUnread, listed, money, problemWords, rowsFor, runWords, sourceLabel, startWords, whenText } from "./search-view.js";
import { drawSimilar, unlikeNow } from "./similar-panel.js";
import { PROPOSED_FIELDS, proposalLines, proposedForm, reasonOf } from "./similar-view.js";

/** @import { WorkFormat } from "../../../vacancy-search/src/contract/index.ts" */
/** @import { CostEntry, RunEntry, SearchView } from "../search.ts" */
/** @import { ProposalView } from "../similar/index.ts" */
/** @import { FormValues, Named, Words } from "./search-view.js" */

const PATH = `/api/groups/${chosen}`;
/** The price is asked through a program that has a minute for its answer. */
const COST_MS = 70_000;
const MAX_EARLIER = 20;
const APIFY_RUNS = "https://console.apify.com/actors/runs";

/** The last answer of the server. @type {SearchView | null} */
let view = null;
let isEditing = false;
/** What the form held when it was filled, to notice what the user has typed. */
let filled = "";
/** The proposal in the form. It may have been replaced or decided about in another tab. @type {ProposalView | null} */
let held = null;
/** The saved filters when the proposal came into the form: the form still has them where the proposal is open. @type {SearchView["filters"]} */
let base = null;
/** The proposal of the form went away in another tab, and the form keeps what was typed. */
let isGone = false;
/** @type {Named[]} */
let countries = [];
/** The prices that were asked for; see `costOf`. @type {CostEntry[] | null} */
let costs = null;
let costError = "";
/** The number of the last question for the price; an older answer is dropped. */
let question = 0;
let isAsking = false;
/** Filters were saved, and their price is to be asked. */
let isPriceWanted = false;
/** Sources whose start was sent and is not in `view` yet. @type {Set<string>} */
const sent = new Set();
/** Unfinished paid runs the user has decided to leave. @type {Set<string>} */
const left = new Set();
/** Ended starts whose refusal the user has dealt with. @type {Set<string>} */
const settled = new Set();
/** Sources that have worked since the search began. @type {Set<string>} */
const worked = new Set();

const countryPicker = namePicker("countries", "country");
const languagePicker = namePicker("languages", "language");
languagePicker.offer(LANGUAGES);

// The form

const formats = /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('#filters-form input[name="formats"]')]);

/** What a number field holds; a browser gives "" for text that is no number. @param {string} id */
const typed = (id) => (field(id).validity.badInput ? "?" : field(id).value);

/** @returns {FormValues} */
const readForm = () => ({
  titles: field("titles").value,
  withoutTitles: field("withoutTitles").value,
  countries: countryPicker.codes(),
  formats: formats.filter(({ checked }) => checked).map(({ value }) => /** @type {WorkFormat} */ (value)),
  days: typed("days"),
  limit: typed("limit"),
  size: [typed("size-min"), typed("size-max")],
  years: [typed("years-min"), typed("years-max")],
  languages: languagePicker.codes(),
  withoutCompanies: field("withoutCompanies").value,
  noAgencies: field("noAgencies").checked,
});

/** @param {FormValues} values */
function fillForm(values) {
  for (const name of /** @type {const} */ (["titles", "withoutTitles", "days", "limit", "withoutCompanies"])) field(name).value = values[name];
  for (const box of formats) box.checked = values.formats.some((format) => format === box.value);
  for (const name of /** @type {const} */ (["size", "years"])) [field(`${name}-min`).value, field(`${name}-max`).value] = values[name];
  field("noAgencies").checked = values.noAgencies;
  countryPicker.set(values.countries);
  languagePicker.set(values.languages);
  for (const name of PROBLEM_FIELDS) complain(name, "");
  const more = [values.size.join(""), values.years.join(""), values.languages.length, values.withoutCompanies, values.noAgencies].filter(Boolean).length;
  byId("more-count").textContent = more > 0 ? `(${more} set)` : "";
  for (const list of lists) grow(list);
  filled = formState();
}

const lists = /** @type {HTMLTextAreaElement[]} */ ([...document.querySelectorAll("#filters-form textarea")]).map((list) => ({ list, least: list.rows }));
/** @param {typeof lists[number]} entry */
const grow = ({ list, least }) => void (list.rows = rowsFor(list.value, least));

/** With names that are typed and not added yet. */
const formState = () => JSON.stringify([readForm(), field("countries").value, field("languages").value]);
const isTouched = () => isEditing && formState() !== filled;

const PROBLEM_FIELDS = ["titles", "days", "limit", "size", "years"];

/** Shows a problem at its field; "" for none. @param {string} name @param {string} text */
function complain(name, text) {
  say(text, `${name}-problem`);
  for (const id of name === "size" || name === "years" ? [`${name}-min`, `${name}-max`] : [name]) byId(id).setAttribute("aria-invalid", String(text !== ""));
}

function openForm() {
  isEditing = true;
  held = null;
  isGone = false;
  fillForm(formOf(view?.filters ?? null));
}

function closeForm() {
  isEditing = false;
  held = null;
  isGone = false;
}

// The proposal

const waitingProposal = () => {
  const proposal = view?.similar.proposal ?? null;
  return proposal && proposal.proposed_at !== held?.proposed_at ? proposal : null;
};

/** @param {ProposalView} proposal */
function showProposal(proposal) {
  isEditing = true;
  held = proposal;
  isGone = false;
  base = view?.filters ?? null;
  fillForm(proposedForm(base, proposal.filters));
  // Also for one that stays open: its reason says what was seen.
  /** @type {HTMLDetailsElement} */ (byId("more-filters")).open = /** @type {const} */ (["size", "years", "languages"]).some((name) => reasonOf(proposal, name, base, countries));
}

/** Somebody is at the form or about to start a search: nothing may change under the hand. */
const isAtWork = () => isTouched() || ["filters-form", "sources"].some((id) => byId(id).contains(document.activeElement)) || byId("sources").matches(":hover");

/** Brings the form in line with the proposal of the server. What the user has typed is never replaced here. */
function followProposal() {
  const proposal = view?.similar.proposal ?? null;
  if (held && !proposal) {
    if (isTouched()) {
      held = null;
      isGone = true;
    } else closeForm();
  } else if (held && proposal?.proposed_at === held.proposed_at) held = proposal;
  const waiting = waitingProposal();
  if (waiting && !isAtWork()) showProposal(waiting);
}

/** @param {keyof typeof PROPOSED_FIELDS} name */
function drawReason(name) {
  const box = byId(`${name}-reason`);
  const why = held && reasonOf(held, name, base, countries);
  box.hidden = !why;
  if (!why) return box.replaceChildren();
  const { lines, quotes } = why;
  const texts = quotes.map(({ quote, name: from }) => el("blockquote", "", quote, el("cite", "", from)));
  box.replaceChildren(...lines.map(({ label, text }) => el("p", "", el("strong", "", label), ` ${text}`)), ...(texts.length > 0 ? [openable(`reason:${name}`, "note", el("summary", "", "In the texts"), ...texts)] : []));
}

function drawProposal() {
  const unlike = view ? unlikeNow(view.similar) : "";
  const hasFilters = view?.filters != null;
  redraw("proposal", [held, base, unlike, hasFilters], () => {
    byId("proposal").hidden = !held;
    byId("proposal-lines").replaceChildren(...(held ? proposalLines(held, hasFilters, unlike).map(({ tone, text }) => el("p", tone, text)) : []));
    for (const name of /** @type {(keyof typeof PROPOSED_FIELDS)[]} */ (Object.keys(PROPOSED_FIELDS))) drawReason(name);
  }, "search-title");
  const waiting = waitingProposal();
  byId("proposal-waits").hidden = !waiting && !isGone;
  byId("proposal-show").hidden = !waiting;
  setText(byId("proposal-waits-text"), waiting ? `Claude Code has proposed filters. ${isTouched() ? "If you show them, they replace what you have typed in the form." : "They are not saved yet."}` : isGone ? "The proposal was saved or discarded in another tab. What you have typed is still here." : "");
}

async function saveForm() {
  const areNamesKnown = [countryPicker.commit(), languagePicker.commit()].every(Boolean);
  const { filters, problems } = filtersOf(readForm());
  for (const name of PROBLEM_FIELDS) complain(name, problems.find(({ field: wrong }) => wrong === name)?.text ?? "");
  if (problems.length > 0 || !areNamesKnown) {
    const wrong = /** @type {HTMLElement | null} */ (document.querySelector('#filters-form [aria-invalid="true"]'));
    const folded = wrong?.closest("details");
    if (folded) folded.open = true;
    return wrong?.focus();
  }
  // One that is not the current one any more cannot be saved as a proposal: these are filters of the user then.
  if (held && held.proposed_at === view?.similar.proposal?.proposed_at) await ask(`${PATH}/similar/save`, { filters, proposed_at: held.proposed_at });
  else await ask(`${PATH}/filters`, filters);
  closeForm();
  settle();
  // The price is for the new filters, so it is asked when they are in `view`.
  isPriceWanted = true;
}

// Prices and starts

/** The refusals shown so far are about the state before this decision of the user. */
function settle() {
  for (const { id, state } of view?.starts ?? []) if (state === "ended") settled.add(id);
}

async function askPrice() {
  const own = ++question;
  isAsking = true;
  costs = null;
  costError = "";
  settle();
  draw();
  try {
    const { sources } = await ask(`${PATH}/search/cost`, {}, COST_MS);
    if (own === question) costs = sources;
  } catch (error) {
    if (own === question) costError = messageOf(error);
  }
  if (own !== question) return;
  isAsking = false;
  draw();
}

/** The price of a source. It counts only for the filters and the last run it was asked for. @param {string} source */
const costOf = (source) => costs?.find((entry) => entry.source === source && entry.basis === view?.sources.find(({ name }) => name === source)?.basis);

/** Sends a start once; the buttons of these sources are away until the answer is drawn. @param {string[]} sources @param {string} path @param {object} body */
async function send(sources, path, body) {
  if (sources.some((source) => sent.has(source))) return;
  for (const source of sources) sent.add(source);
  draw();
  await act(() => ask(`${PATH}/search/${path}`, body));
  for (const source of sources) sent.delete(source);
  draw();
}

/** @param {string} source @param {number} sum @param {string} basis */
function pay(source, sum, basis) {
  const obstacle = view?.sources.find(({ name }) => name === source)?.obstacle;
  // One price is good for one click: the next search asks for it again.
  costs = null;
  void send([source], "start", { sources: [source], max_cost_usd: sum, basis: { [source]: basis }, ...(obstacle && left.has(obstacle.run_id) && { leave_unfinished: true }) });
}

// Drawing

/** @param {string} key @param {string} text @param {() => void} run @param {string} [className] */
function button(key, text, run, className = "") {
  const element = keyed(el("button", className, text), key);
  element.type = "button";
  // The second click of a double click may hit a button that has just come to this place.
  element.addEventListener("click", (event) => event.detail < 2 && run());
  return element;
}

/** @param {string} source */
const lastRun = (source) => view?.runs.find((run) => run.source === source);

/** @param {string} source */
const isWorking = (source) => {
  const last = lastRun(source);
  return sent.has(source) || (last !== undefined && isGoing(last)) || (view?.starts.some(({ state, sources }) => state === "working" && sources.includes(source)) ?? false);
};

/** @param {string} key @param {Words} words */
const detailsOf = (key, { details }) => (details.length > 0 ? openable(`details:${key}`, "note", el("summary", "", details.length === 1 ? "Details" : `Details (${details.length})`), el("ul", "bullets", ...details.map((text) => el("li", "", text)))) : null);

/** @param {RunEntry} run */
const getResults = ({ id, source, max_cost_usd }) => button(`continue:${id}`, max_cost_usd > 0 ? "Get the results" : "Continue", () => void send([source], "continue", { run_id: id }));

/** How the last search of a source goes or went. @param {string} source @param {boolean} isNamed */
function progressRow(source, isNamed) {
  const last = lastRun(source);
  const starts = view?.starts.filter(({ id }) => !settled.has(id)) ?? [];
  const starting = sent.has(source) || isStarting(starts, last, source);
  const refused = startWords(starts, source, last);
  /** @type {Words | null} */
  const words = starting ? { tone: "", text: "Starting…", details: [] } : (refused ?? (last ? runWords(last) : null));
  if (!words) return null;
  const isRunShown = last !== undefined && !starting && !refused;
  return el(
    "li",
    "",
    el("p", "", isNamed ? el("strong", "", `${sourceLabel(source)}: `) : null, el("span", words.tone, words.text), isRunShown && !isGoing(last) ? el("span", "note", ` ${whenText(last.finished_at ?? last.created_at, new Date())}`) : null),
    last?.can_continue && !isWorking(source) ? getResults(last) : null,
    detailsOf(source, words),
  );
}

/** @param {string[]} free */
function freeCard(free) {
  const wasSearched = free.some(lastRun);
  // A start that broke off says the same for each of its sources: once is enough.
  const isBroken = view?.starts.some(({ id, state, results, sources }) => state === "ended" && !results && !settled.has(id) && free.every((source) => sources.includes(source) && startWords(view?.starts ?? [], source, lastRun(source)))) ?? false;
  return el(
    "div",
    "source",
    el("h4", "", "Free sources"),
    el("p", "note", `The job pages of companies at ${listed(free.map(sourceLabel))}.`),
    isEditing || free.some(isWorking) ? null : button("free", wasSearched ? "Search again" : "Search the free sources", () => void send(free, "start", { sources: free }), wasSearched ? "" : "primary"),
    el("ul", "progress", ...(isBroken && !free.some(isWorking) ? free.slice(0, 1) : free).map((source) => progressRow(source, !isBroken || isWorking(source)))),
  );
}

/** What can be done with a paid source now. @param {SearchView["sources"][number]} source @returns {(Node | null)[]} */
function paidActions({ name, obstacle }) {
  if (isEditing || isWorking(name)) return [];
  const label = sourceLabel(name);
  if (obstacle && obstacle.refusal !== "going_on" && !left.has(obstacle.run_id)) {
    const leave = () => {
      left.add(obstacle.run_id);
      void askPrice();
    };
    if (obstacle.refusal === "unread_results") return [button(`leave:${name}`, "Leave them and pay for a new search", leave, "quiet")];
    return [el("p", "", externalLink("Open the runs at Apify", APIFY_RUNS)), button(`leave:${name}`, "I have looked, start a new search", leave)];
  }
  if (isAsking) return [keyed(focusable(el("p", "note", "Checking the price…")), `price:${name}`)];
  const cost = costOf(name);
  const check = (/** @type {string} */ text) => button(`price:${name}`, text, () => void askPrice());
  if (cost?.max_cost_usd) {
    const sum = cost.max_cost_usd;
    return [keyed(focusable(el("p", "note", costNote(cost, new Date()))), `price:${name}`), button(`pay:${name}`, `Search ${label}, up to ${money(sum)}`, () => pay(name, sum, cost.basis))];
  }
  if (cost?.problem) {
    const words = problemWords(name, cost.problem);
    return [el("p", words.tone, words.text), detailsOf(`price:${name}`, words), check("Check again")];
  }
  if (costs?.some(({ source }) => source === name)) return [el("p", "note", "The filters or the last search have changed since you saw the price."), check("Check the price")];
  return [costError ? el("p", "bad", `The price is not known: ${costError}`) : el("p", "note", "It costs money, taken from your Apify account. To see the price costs nothing."), check("Check the price")];
}

/** @param {HTMLElement} element */
function focusable(element) {
  element.tabIndex = -1;
  return element;
}

/** @param {SearchView} now */
function drawSources({ filters, sources }) {
  const free = sources.filter(({ is_paid }) => !is_paid).map(({ name }) => name);
  const paid = sources.filter(({ is_paid }) => is_paid);
  const gaps = gapSentences(sources.map(({ name }) => ({ source: name, not_applied: ((costOf(name) ?? lastRun(name))?.not_applied ?? []).filter((filter) => filters?.[filter] != null) })));
  byId("sources").replaceChildren(
    freeCard(free),
    ...paid.map((source) => el("div", "source", el("h4", "", sourceLabel(source.name)), el("ul", "progress", progressRow(source.name, false)), ...paidActions(source))),
    ...(gaps.length > 0 ? [el("p", "note gaps", gaps.join(" "))] : []),
  );
}

/** @param {RunEntry[]} runs */
function drawEarlier(runs) {
  const earlier = runs.filter((run) => run !== lastRun(run.source));
  const rows = earlier.slice(0, MAX_EARLIER).map((run) => el("li", "", `${whenText(run.created_at, new Date())}, ${sourceLabel(run.source)}: ${runWords(run).text}`, isUnread(run) && !isWorking(run.source) ? getResults(run) : null));
  byId("earlier").replaceChildren(...(earlier.length > 0 ? [openable("earlier", "note", el("summary", "", `Earlier searches (${earlier.length})`), el("ul", "bullets", ...rows))] : []));
}

/** Says when a search begins and ends; the counts in between are not read out. @param {SearchView} now */
function drawStatus({ sources }) {
  const working = sources.filter(({ name }) => isWorking(name));
  for (const { name } of working) worked.add(name);
  if (working.length > 0) return say("The search goes on even when you close this page.", "search-status");
  if (worked.size === 0) return;
  const runs = [...worked].map((name) => ({ name, run: lastRun(name), refused: startWords(view?.starts ?? [], name, lastRun(name)) !== null }));
  worked.clear();
  const added = runs.reduce((sum, { run, refused }) => sum + (refused ? 0 : (run?.counts?.added ?? 0)), 0);
  const failed = runs.filter(({ run, refused }) => refused || run?.status !== "succeeded").map(({ name }) => sourceLabel(name));
  say(`The search has ended. ${added > 0 ? `${added.toLocaleString("en")} new in the list below.` : "Nothing new was found."}${failed.length > 0 ? ` There was a problem with ${listed(failed)}, see above.` : ""}`, "search-status");
}

/** The rows of the found list stay where they are under the pointer. */
const draw = () => holdPlace(drawNow);

function drawNow() {
  const now = view;
  if (!now) return;
  drawSimilar(now.similar);
  drawProposal();
  const { filters, sources, runs, starts } = now;
  byId("filters-form").hidden = !isEditing;
  byId("filters-cancel").hidden = !filters || held !== null;
  byId("proposal-discard").hidden = !held;
  byId("filters-line").hidden = isEditing || !filters;
  byId("sources").hidden = !filters;
  const summary = filters ? filtersSummary(filters, countries) : "";
  if (byId("filters-summary").textContent !== summary) byId("filters-summary").textContent = summary;
  redraw("sources", [filters, sources, runs, starts, isEditing, isAsking, costs, costError, [...sent], [...left], [...settled]], () => drawSources(now), "search-title");
  redraw("earlier", [runs, starts, [...sent]], () => drawEarlier(runs), "search-title");
  drawStatus(now);
}

async function loadCountries() {
  if (countries.length > 0) return;
  countries = await ask("/api/countries");
  countryPicker.offer(countries);
}

/** Draws the state of the search. What the user has typed stays. @param {SearchView | null} next null when it cannot be read @param {string} error */
export async function drawSearch(next, error) {
  say(error, "search-error");
  if (!next) return;
  await loadCountries();
  view = next;
  holdPlace(() => {
    const hadFocus = byId("filters-form").contains(document.activeElement);
    followProposal();
    if (!next.filters && !isEditing) openForm();
    drawNow();
    // The form was closed because its proposal is gone.
    if (hadFocus && !isEditing) byId("filters-change").focus({ preventScroll: true });
  });
  if (isPriceWanted) {
    isPriceWanted = false;
    void askPrice();
  }
}

byId("filters-change").addEventListener("click", () => {
  openForm();
  draw();
  byId("titles").focus();
});
byId("proposal-show").addEventListener("click", () => {
  const waiting = waitingProposal();
  if (!waiting) return;
  showProposal(waiting);
  draw();
  byId("proposal-title").focus();
});
byId("proposal-discard").addEventListener("click", ({ currentTarget }) => {
  const proposal = held;
  void busy([/** @type {HTMLButtonElement} */ (currentTarget)], async () => {
    // A newer one that waits is not meant.
    if (proposal && proposal.proposed_at === view?.similar.proposal?.proposed_at) await ask(`${PATH}/similar/discard`, { proposed_at: proposal.proposed_at });
    closeForm();
  }).then(() => {
    if (!held) (isEditing ? byId("search-title") : byId("filters-change")).focus();
  });
});
byId("filters-cancel").addEventListener("click", () => {
  closeForm();
  draw();
  byId("filters-change").focus();
});
byId("filters-form").addEventListener("input", ({ target }) => {
  const name = target instanceof HTMLElement ? target.id.replace(/-(?:min|max)$/, "") : "";
  if (PROBLEM_FIELDS.includes(name)) complain(name, "");
  const own = lists.find(({ list }) => list === target);
  if (own) grow(own);
});
byId("countries-eu").addEventListener("click", () => countryPicker.add(EU));
byId("filters-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void busy([/** @type {HTMLButtonElement} */ (document.querySelector("#filters-form .primary"))], saveForm).then(() => {
    if (!isEditing) byId("filters-change").focus();
  });
});
