// The found list of a group: rows to take or to hide, with the text on request. A poll never moves the rows somebody
// works with: new vacancies and a new order wait behind a button then.
import { byId, el, externalLink, keepFocus, reconcile, setText } from "./dom.js";
import { act, ask, busy, chosen, field, keyed, messageOf, say } from "./groups-dom.js";
import { chooseFound, factsOf, textBlocks, yearsText } from "./found-view.js";
import { drawMarket, drawReading, fitBox, fitLine } from "./rank-panel.js";
import { failureWords, isSameFor, withoutSimilarity } from "./rank-view.js";
import { counted, isGoing, languageName, sourceLabel } from "./search-view.js";
import { knowExamples, similarBox, similarLine } from "./similar-panel.js";

/** @import { FoundDetails, FoundEntry, Mark, Taken } from "../found.ts" */
/** @import { RankedView, RankingView } from "../rank/index.ts" */
/** @import { ReadingState } from "../readings.ts" */
/** @import { SearchView } from "../search.ts" */

const PATH = `/api/groups/${chosen}`;
const PAGE = 50;

/** @type {FoundEntry[]} */
let entries = [];
let version = "";
/** The number of the last question for the list; an older answer is dropped. */
let question = 0;
/** Vacancies that have been shown once: only others can surprise the user. @type {Set<string>} */
const seen = new Set();
/** The ranking the rows show, and the newest one. They differ while somebody works in the list. @type {RankingView | null} */
let ranking = null;
/** @type {RankingView | null} */
let latest = null;
/** The vacancies of `ranking`, and their places. @type {Map<string, RankedView>} */
let ranked = new Map();
/** @type {Map<string, number>} */
let places = new Map();
let rankingVersion = "";
let isRanking = false;
/** It failed or takes long: new vacancies come into the list without a place. */
let hasNoRanking = false;
/** @type {ReadingState} */
let reading = { started: null, now: 0, touched_at: null };
/** The first ranking takes so long that the list is shown without it. */
const PATIENCE_MS = 5000;
/** The server stops a ranking before that. */
const RANKING_MS = 90_000;
/** @typedef {"fit" | "similar" | "date" | "company"} Sort */
/** The order the user has chosen; null for the one that suits. @type {Sort | null} */
let wanted = null;
/** The filters came from the vacancies of the group, so the most similar ones are wanted first. `isFromExamplesNow` is newer while somebody works in the list. */
let isFromExamples = false;
let isFromExamplesNow = false;
/** The places by similarity; null when there is nothing to compare with. @type {Map<string, number> | null} */
let similarPlaces = null;
const wantedSort = () => wanted ?? (isFromExamples ? "similar" : "fit");
/** The order there is: without a profile no fit is known, without vacancies in the group nothing is similar. @returns {Sort} */
function sortNow() {
  const sort = wantedSort() === "similar" && !similarPlaces ? "fit" : wantedSort();
  return sort === "fit" && ranking?.profile !== "ready" ? "date" : sort;
}
/** @type {Mark} */
let mark = "new";
let shown = PAGE;
let isSearching = false;
/** Rows with their text open. @type {Set<string>} */
const open = new Set();
/** @type {Map<string, FoundDetails>} */
const texts = new Map();
/** Takes the last decision back. @type {{ id: string, run: () => Promise<unknown> } | null} */
let undo = null;

const list = byId("found");
const tabs = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll("#found-tabs button")]);

/** @param {FoundEntry} entry */
const nameOf = ({ title, company }) => `${title}, ${company}`;

/** @param {{ id: string, run: () => Promise<unknown> } | null} next @param {string} [text] */
function offerUndo(next, text = "") {
  undo = next;
  setText(byId("undo-text"), text);
  byId("undo").hidden = !next;
}

/** Makes a change and offers to take it back. @param {FoundEntry} entry @param {string} text @param {() => Promise<unknown>} change @param {() => Promise<unknown>} back */
async function decide(entry, text, change, back) {
  await change();
  offerUndo({ id: entry.id, run: back }, `${text}: ${nameOf(entry)}`);
}

/** @param {string} action @param {FoundEntry} entry @returns {Promise<any>} */
const change = (action, { id }) => ask(`${PATH}/found/${action}`, { ids: [id] });

/** @param {FoundEntry} entry */
async function take(entry) {
  const { taken: [taken], failed } = /** @type {Taken} */ (await change("take", entry));
  if (!taken) throw new Error(`${nameOf(entry)} could not be taken: ${failed[0]?.error}`);
  // To take back what this click did not do would remove the choice of somebody else.
  if (!taken.added) return say(`${nameOf(entry)} was in the group already.`);
  offerUndo({ id: entry.id, run: () => removeTaken(taken.vacancy_id) }, `Taken into the group: ${nameOf(entry)}`);
}

/** @param {string} vacancyId */
const removeTaken = (vacancyId) => ask(`${PATH}/remove`, { ids: [vacancyId] });

/** @type {Record<Mark, [string, (entry: FoundEntry) => Promise<unknown>][]>} */
const ACTIONS = {
  new: [
    ["Take", take],
    ["Hide", (entry) => decide(entry, "Hidden", () => change("hide", entry), () => change("show", entry))],
  ],
  taken: [["Remove from the group", (entry) => decide(entry, "Removed from the group", () => removeTaken(entry.vacancy_id ?? ""), () => change("take", entry))]],
  hidden: [["Show again", (entry) => decide(entry, "Not hidden any more", () => change("show", entry), () => change("hide", entry))]],
};

/** @param {FoundDetails} details */
function detailsPart({ description, skills, seniority, years_of_experience, language, postings, url }) {
  const facts = [seniority, years_of_experience && `${yearsText(years_of_experience)} of experience`, language && `in ${languageName(language)}`, skills && `Skills: ${skills.join(", ")}`].filter(Boolean).join(" · ");
  const others = postings.filter((posting) => posting.url !== url);
  /** @type {HTMLElement[]} */
  const parts = [];
  for (const { kind, text } of textBlocks(description)) {
    if (kind !== "item") parts.push(el(kind === "heading" ? "h5" : "p", "", text));
    else {
      const last = parts.at(-1);
      if (last?.tagName === "UL") last.append(el("li", "", text));
      else parts.push(el("ul", "bullets", el("li", "", text)));
    }
  }
  return [
    facts ? el("p", "note", facts) : null,
    ...parts,
    others.length > 0 ? el("p", "note", "Also published: ", ...others.slice(0, 20).flatMap((posting, i) => [i > 0 ? ", " : "", externalLink(posting.places[0] ?? sourceLabel(posting.source), posting.url)])) : null,
  ].filter((part) => part !== null);
}

/** @param {HTMLElement} row @param {string} id */
async function toggleText(row, id) {
  if (open.has(id)) open.delete(id);
  else open.add(id);
  drawText(row, id);
  if (!open.has(id) || texts.has(id)) return;
  try {
    texts.set(id, await ask(`${PATH}/found/${encodeURIComponent(id)}`));
    drawText(row, id);
  } catch (error) {
    open.delete(id);
    drawText(row, id);
    say(`The text could not be loaded: ${messageOf(error)}`);
  }
}

/** @param {HTMLElement} row @param {string} id */
function drawText(row, id) {
  const isOpen = open.has(id);
  const box = /** @type {HTMLElement} */ (row.querySelector(".found-text"));
  const toggle = /** @type {HTMLElement} */ (row.querySelector(".read"));
  toggle.setAttribute("aria-expanded", String(isOpen));
  setText(toggle, isOpen ? "Close" : "Read");
  box.hidden = !isOpen;
  const details = texts.get(id);
  if (!isOpen) box.replaceChildren();
  else if (details) box.replaceChildren(...[fitBox(ranked.get(id)), similarBox(ranked.get(id), ranking?.examples ?? []), ...detailsPart(details)].filter((part) => part !== null));
  else box.replaceChildren(el("p", "note", "Loading…"));
}

/** @param {FoundEntry} entry */
function createRow({ id }) {
  const row = el("li", "found", el("div", "found-main"), el("div", "found-actions"), el("div", "found-text"));
  const read = keyed(el("button", "read"), "read");
  read.type = "button";
  read.addEventListener("click", () => void toggleText(row, id));
  row.querySelector(".found-actions")?.append(read);
  drawText(row, id);
  return row;
}

/** @param {HTMLElement} row @param {FoundEntry} entry */
function updateRow(row, entry) {
  const fit = ranked.get(entry.id);
  const bySimilarity = sortNow() === "similar";
  // One that was taken is in the group itself.
  const similar = bySimilarity && entry.mark !== "taken" ? similarLine(fit, ranking?.examples ?? []) : null;
  // In the other orders a new similarity alone changes nothing here: an open text would move. It is shown when it is opened again.
  const state = JSON.stringify([entry, fit && (bySimilarity ? fit : withoutSimilarity(fit)), similar?.textContent]);
  if (row.dataset.state === state) return;
  row.dataset.state = state;
  const [main, actions] = /** @type {HTMLElement[]} */ ([...row.children]);
  const facts = factsOf(entry, new Date());
  const link = externalLink(entry.title, entry.url);
  link.classList.add("found-title");
  main?.replaceChildren(link, el("p", "note", el("span", "company", entry.company), ...facts.map((fact) => ` · ${fact}`)), ...[fitLine(fit), similar].filter((line) => line !== null));
  main?.querySelector("p")?.setAttribute("title", entry.places.join("; "));
  const read = /** @type {HTMLElement} */ (row.querySelector(".read"));
  read.setAttribute("aria-label", `Read the text: ${nameOf(entry)}`);
  const buttons = ACTIONS[entry.mark].map(([text, run]) => {
    const button = keyed(el("button", text === "Take" ? "take" : "", text), text);
    button.type = "button";
    button.setAttribute("aria-label", `${text}: ${nameOf(entry)}`);
    // The second click of a double click, or a key held down, would hit the row that has moved up.
    button.addEventListener("click", (event) => event.detail < 2 && void busy([button], () => run(entry)));
    button.addEventListener("keydown", (event) => event.repeat && event.preventDefault());
    return button;
  });
  actions?.replaceChildren(read, ...buttons);
  if (open.has(entry.id)) drawText(row, entry.id);
}

/** Vacancies come with their place in the order: until it is known, they are not offered. */
const newestIds = () => new Set(latest?.vacancies.map(({ id }) => id));

/** The new vacancies that wait for the button. */
function waiting() {
  const known = newestIds();
  return entries.filter((entry) => entry.mark === "new" && !seen.has(entry.id) && (hasNoRanking || known.has(entry.id)));
}

/** The pointer or the focus is in the list. */
const isTouched = () => list.contains(document.activeElement) || list.matches(":hover");

/** Makes a change above the list. The rows somebody has under the pointer or the focus stay where they are on the screen. @param {() => void} change */
export function holdPlace(change) {
  const before = isTouched() ? list.getBoundingClientRect().top : null;
  change();
  if (before !== null) window.scrollBy({ top: list.getBoundingClientRect().top - before, behavior: "instant" });
}

/** Somebody reads or chooses in the list: a row that comes in above would move the buttons away under the pointer. */
const isInUse = () => list.childElementCount > 0 && (isTouched() || [...list.children].some((row) => open.has(/** @type {HTMLElement} */ (row).dataset.key ?? "")));

function draw() {
  const focused = /** @type {HTMLElement | null} */ (document.activeElement);
  const row = focused?.closest("#found > li");
  const place = row ? [...list.children].indexOf(row) : -1;

  const query = field("found-query").value;
  const known = entries.filter((entry) => entry.mark !== "new" || seen.has(entry.id));
  const isRanked = ranking?.profile === "ready";
  const chosenEntries = chooseFound(known, { mark, query, sort: sortNow(), places: sortNow() === "similar" && similarPlaces ? similarPlaces : places });
  /** @type {HTMLOptionElement} */ (byId("found-by-fit")).disabled = !isRanked;
  const bySimilarity = /** @type {HTMLOptionElement} */ (byId("found-by-similarity"));
  bySimilarity.hidden = bySimilarity.disabled = !similarPlaces;
  field("found-sort").value = sortNow();
  const rows = chosenEntries.slice(0, shown);
  keepFocus(() => reconcile(list, rows, ({ id }) => id, createRow, updateRow));

  for (const tab of tabs) {
    tab.setAttribute("aria-pressed", String(tab.dataset.mark === mark));
    setText(/** @type {HTMLElement} */ (tab.querySelector("span")), entries.filter((entry) => entry.mark === tab.dataset.mark).length.toLocaleString("en"));
  }
  const more = mark === "new" ? waiting().length : 0;
  const hasNewOrder = latest !== ranking;
  const isWanted = more > 0 || hasNewOrder || (mark === "new" && isSearching && list.childElementCount > 0);
  const pending = byId("found-pending");
  holdPlace(() => void (pending.hidden = !isWanted));
  pending.classList.toggle("empty", more === 0 && !hasNewOrder);
  setText(pending, `Show ${[more > 0 ? counted(more, "more found vacancy", "more found vacancies") : "", hasNewOrder ? "the new results and order" : ""].filter(Boolean).join(" and ")}`);
  byId("found-tools").hidden = entries.length === 0;
  byId("found-more").hidden = rows.length === chosenEntries.length;
  setText(byId("found-shown"), `${rows.length.toLocaleString("en")} of ${chosenEntries.length.toLocaleString("en")} shown`);
  const empty = {
    new: isFirstRanking() ? "Comparing the found vacancies with your profile…" : entries.length === 0 ? (isSearching ? "The first ones come here soon." : "The search has found nothing yet.") : "No new ones. Search again on another day, or change the filters.",
    taken: "You have not taken any yet.",
    hidden: "You have not hidden any.",
  };
  byId("found-empty").hidden = rows.length > 0 || (more > 0 && mark === "new");
  setText(byId("found-empty"), query.trim() !== "" && entries.some((entry) => entry.mark === mark) ? "Nothing in this list fits the words above." : empty[mark]);

  // The row went away with its button: go on with the next row.
  if (!row || row.isConnected) return;
  const next = list.children[Math.min(place, list.childElementCount - 1)];
  const same = /** @type {HTMLElement | null | undefined} */ (next?.querySelector(`[data-key="${CSS.escape(focused?.dataset.key ?? "")}"]`) ?? next?.querySelector("button"));
  (same ?? byId("found-title")).focus({ preventScroll: true });
}

/** The first ranking is on its way, and the list waits for its order. */
const isFirstRanking = () => entries.length > 0 && !latest && !hasNoRanking;

/** Takes the waiting vacancies and the newest order into the list. */
function letIn() {
  const known = newestIds();
  for (const { id } of entries) if (hasNoRanking || known.has(id)) seen.add(id);
  // New filters from examples are a new wish, whatever was chosen before.
  if (isFromExamplesNow && !isFromExamples) wanted = null;
  isFromExamples = isFromExamplesNow;
  useLatest();
}

function useLatest() {
  ranking = latest;
  ranked = new Map(ranking?.vacancies.map((entry) => [entry.id, entry]));
  places = new Map(ranking?.vacancies.map(({ id }, place) => [id, place]));
  similarPlaces = ranking?.by_similarity ? new Map(ranking.by_similarity.map((id, place) => [id, place])) : null;
  drawMarket(ranking?.market ?? null);
}

/** Shows what is known now, where nobody works in the list. */
function settle() {
  if (!isInUse()) letIn();
  else if (latest && isSameFor(ranking, latest, seen, wantedSort() === "similar")) useLatest();
  holdPlace(() => drawReading(latest, reading));
  draw();
}

/** @param {string} text */
function sayFailure(text) {
  holdPlace(() => {
    say(text, "ranking-error");
    byId("ranking-problem").hidden = text === "";
  });
}

/** Asks for the ranking of this version. It takes a moment, so nothing waits for it. @param {string} version */
async function followRanking(version) {
  if (isRanking || version === rankingVersion) return;
  isRanking = true;
  const slow = setTimeout(() => {
    if (latest) return;
    hasNoRanking = true;
    say("The vacancies are still being compared with your profile. The list is by date meanwhile.", "ranking-slow");
    settle();
  }, PATIENCE_MS);
  try {
    /** @type {RankingView & { version: string }} */
    const answer = await ask(`${PATH}/ranking`, undefined, RANKING_MS);
    latest = answer;
    knowExamples(answer.examples);
    rankingVersion = answer.version;
    hasNoRanking = false;
    sayFailure("");
  } catch (error) {
    const { code, details } = /** @type {{ code?: number, details?: { version?: string } }} */ (error);
    // No answer at all: asked again with the next poll. A ranking that failed waits for another version or for the user.
    if (code !== undefined) {
      rankingVersion = details?.version ?? version;
      hasNoRanking = true;
      sayFailure(failureWords(latest?.profile === "ready"));
    }
  }
  clearTimeout(slow);
  say("", "ranking-slow");
  isRanking = false;
  settle();
}

/** Asks for the list when it may have changed. @param {SearchView | null} search null when the search cannot be read */
export async function showFound(search) {
  if (!search) return;
  const { found, runs } = search;
  reading = search.reading;
  byId("found-section").hidden = runs.length === 0 && found.new + found.hidden + found.taken === 0;
  const wasSearching = isSearching;
  isSearching = runs.some(isGoing);
  void followRanking(found.ranking_version);
  holdPlace(() => drawReading(latest, reading));
  isFromExamplesNow = search.filters_from === "examples";
  const isNewWish = isFromExamplesNow !== isFromExamples && !isInUse();
  if (isNewWish) letIn();
  if (found.version === version) return void ((wasSearching !== isSearching || isNewWish) && draw());
  const own = ++question;
  try {
    /** @type {FoundEntry[]} */
    const answer = await ask(`${PATH}/found`);
    if (own !== question) return;
    entries = answer;
    version = found.version;
    say("", "found-error");
  } catch (error) {
    // Asked again with the next poll.
    if (own === question) say(`The list could not be loaded: ${messageOf(error)}`, "found-error");
    return;
  }
  for (const { id, mark: decided } of entries) if (decided !== "new") seen.add(id);
  if (!isInUse()) letIn();
  draw();
}

/** Draws another choice from the start of the list. */
function restart() {
  shown = PAGE;
  offerUndo(null);
  draw();
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    mark = /** @type {Mark} */ (tab.dataset.mark);
    letIn();
    restart();
  });
}
byId("found-query").addEventListener("input", restart);
byId("found-sort").addEventListener("change", () => {
  const sort = /** @type {Sort} */ (field("found-sort").value);
  letIn();
  wanted = sort;
  restart();
});
byId("found-next").addEventListener("click", () => {
  shown += PAGE;
  draw();
  if (byId("found-more").hidden) /** @type {HTMLElement | null} */ (list.children[shown - PAGE]?.querySelector("button"))?.focus({ preventScroll: true });
});
byId("found-pending").addEventListener("click", () => {
  letIn();
  draw();
  byId("found-title").focus({ preventScroll: true });
});
byId("ranking-retry").addEventListener("click", ({ currentTarget }) => {
  void busy([/** @type {HTMLButtonElement} */ (currentTarget)], async () => {
    await ask(`${PATH}/ranking/retry`, {});
    rankingVersion = "";
    sayFailure("");
    byId("found-title").focus({ preventScroll: true });
  });
});
byId("undo-button").addEventListener("click", () => {
  const last = undo;
  if (!last) return;
  void act(async () => {
    offerUndo(null);
    await last.run();
  }).then(() => {
    const row = /** @type {HTMLElement[]} */ ([...list.children]).find((one) => one.dataset.key === last.id);
    (row?.querySelector("button") ?? byId("found-title")).focus({ preventScroll: true });
  });
});
