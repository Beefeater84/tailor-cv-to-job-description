// The look-alike search on the page: the button that asks Claude Code for filters and its window, and the similarity of
// a found vacancy. The proposal itself is in the filter form, see `search-panel.js`.
import { byId, el, setText } from "./dom.js";
import { act, ask, busy, chosen, redraw } from "./groups-dom.js";
import { closestText, similarWords, unlikeText, windowWords } from "./similar-view.js";

/** @import { ComparedExample } from "../../../vacancy-search/src/rank/index.ts" */
/** @import { RankedView } from "../rank/index.ts" */
/** @import { SimilarView } from "../similar/index.ts" */

const PATH = `/api/groups/${chosen}/similar`;

/** The vacancies of the group as the newest comparison knows them. @type {ComparedExample[]} */
let examples = [];
/** @param {ComparedExample[]} now */
export const knowExamples = (now) => void (examples = now);

/** The warning about vacancies of different kinds. After a change of the group it waits for the next comparison. @param {SimilarView} similar */
export const unlikeNow = ({ examples: count, reads }) => (count === examples.length ? unlikeText(examples, reads) : "");

/** @type {SimilarView | null} */
let last = null;
/** The user has said that no window is open, so what the server still counts does not matter, until it counts none. */
let isDismissed = false;
/** The start this page has seen at work: the silence of another one is no news. */
let seenStart = "";

const start = /** @type {HTMLButtonElement} */ (byId("similar-start"));

/** @param {SimilarView} similar */
export function drawSimilar(similar) {
  last = similar;
  if (similar.now === 0) isDismissed = false;
  const known = isDismissed ? { ...similar, now: 0 } : similar;
  const unlike = unlikeNow(similar);
  let words = windowWords(known, unlike, new Date());
  const { since = "" } = similar.started ?? {};
  if (words.state === "going") seenStart = since;
  else if (words.state === "silent" && since !== seenStart) words = windowWords({ ...known, started: null }, unlike, new Date());
  const { state, status, note, button } = words;
  // A sentence for a screen reader: it stays in the page, also when the box is hidden.
  setText(byId("similar-status"), status);
  redraw("similar", [state, note, button], () => {
    byId("similar").classList.toggle("empty", state === "hidden");
    setText(byId("similar-note"), note);
    start.hidden = !button;
    setText(start, button ?? "");
    byId("similar-closed").hidden = state !== "going";
    if (state !== "going") byId("similar-command").hidden = true;
  }, "search-title");
}

start.addEventListener("click", () => {
  void busy([start], async () => {
    const { opened, command } = await ask(PATH, { after: last?.started?.since ?? null });
    isDismissed = false;
    const line = byId("similar-command");
    line.replaceChildren(...(opened ? [] : ["Run this in the folder of the project: ", el("code", "", command)]));
    line.hidden = opened;
  });
});
byId("similar-closed").addEventListener("click", () => {
  isDismissed = true;
  void act(() => ask(`${PATH}/closed`, {})).then(() => (start.hidden ? byId("search-title") : start).focus({ preventScroll: true }));
});

/** The line of a row, apart from the fit and without its badge. @param {RankedView | undefined} ranked @param {ComparedExample[]} among */
export function similarLine(ranked, among) {
  const words = similarWords(ranked, among);
  return words && el("p", "similarity", el("strong", words.isStrong ? "strong" : "", words.label), words.text);
}

/** What an opened vacancy says about the closest one of the group. @param {RankedView | undefined} ranked @param {ComparedExample[]} among */
export function similarBox(ranked, among) {
  const text = closestText(ranked, among);
  return text === null ? null : el("div", "similar-box", el("h5", "", "Compared with the vacancies of the group"), similarLine(ranked, among), text ? el("p", "note", text) : null);
}
