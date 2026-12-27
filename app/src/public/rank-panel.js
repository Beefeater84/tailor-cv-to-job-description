// The ranking on the page: the label and the reason of a row, what an opened vacancy says above its text, the button for
// the reading by Claude Code with its progress, and the market map.
import { badge, byId, el, setText } from "./dom.js";
import { act, ask, busy, chosen, redraw } from "./groups-dom.js";
import { ADD_SKILL, ANSWER_WORDS, barPart, fitDetails, marketNotes, marketRows, readingWords, rowWords, stateText } from "./rank-view.js";

/** @import { MarketMap, MarketSkill } from "../../../vacancy-search/src/rank/index.ts" */
/** @import { RankedView, RankingView } from "../rank/index.ts" */
/** @import { ReadingState } from "../readings.ts" */

/** The line of a row under its facts. @param {RankedView | undefined} ranked */
export function fitLine(ranked) {
  const words = rowWords(ranked);
  return words && el("p", "fit", badge(words.label, words.tone), el("span", "note", ` ${words.kind}: `), words.reason);
}

/** @param {string} title @param {string[]} lines @param {HTMLElement | null} [after] */
const part = (title, lines, after = null) => (lines.length > 0 ? [el("h5", "", title), el("ul", "bullets", ...lines.map((line) => el("li", "", line))), after] : []);

/** What is known about the fit of an opened vacancy. @param {RankedView | undefined} ranked */
export function fitBox(ranked) {
  const details = fitDetails(ranked);
  if (!details) return null;
  const { note, covered, missing, alternatives, conditions } = details;
  const items = conditions.map(({ answer, text, quote }) => el("li", "", badge(...ANSWER_WORDS[answer]), ` ${text}`, quote && el("blockquote", "", quote)));
  return el(
    "div",
    "fit-box",
    el("p", "note", note),
    ...part("Your profile covers", covered),
    ...part("Not in your profile", missing, el("p", "note", ADD_SKILL)),
    ...part("One of a choice is enough, and you have another", alternatives),
    ...(items.length > 0 ? [el("h5", "", "Conditions"), el("ul", "conditions", ...items)] : []),
  );
}

// The reading by Claude Code

/** @type {RankingView | null} */
let last = null;
/** @type {ReadingState} */
let reading = { started: null, now: 0 };
/** The user has said that no window is open, so what the server still counts does not matter, until it counts none. */
let isDismissed = false;
/** The start this page has seen at work: the end of another one is no news. */
let seenStart = "";

const start = /** @type {HTMLButtonElement} */ (byId("read"));

/** @param {RankingView | null} ranking @param {ReadingState} now */
export function drawReading(ranking, now) {
  byId("reading").hidden = !ranking;
  reading = now;
  if (now.now === 0) isDismissed = false;
  if (!ranking) return;
  last = ranking;
  const known = isDismissed ? { ...now, now: 0 } : now;
  let words = readingWords(ranking, known, new Date());
  const { since = "" } = now.started ?? {};
  if (words.state === "going") seenStart = since;
  else if (since !== seenStart) words = readingWords(ranking, { started: null, now: 0 }, new Date());
  const { state, status, note, button } = words;
  setText(byId("reading-status"), status);
  redraw("reading", [note, button, state], () => {
    setText(byId("reading-note"), note);
    start.hidden = !button;
    setText(start, button ?? "");
    byId("reading-closed").hidden = state !== "going";
    if (state !== "going") byId("reading-command").hidden = true;
  }, "found-title");
}

start.addEventListener("click", () => {
  void busy([start], async () => {
    const { opened, command } = await ask(`/api/groups/${chosen}/assess`, { wanted: last?.to_read ?? 0, after: reading.started?.since ?? null });
    isDismissed = false;
    const line = byId("reading-command");
    line.replaceChildren(...(opened ? [] : ["Run this in the folder of the project: ", el("code", "", command)]));
    line.hidden = opened;
  });
});
byId("reading-closed").addEventListener("click", () => {
  isDismissed = true;
  void act(() => ask(`/api/groups/${chosen}/assess/closed`, {})).then(() => (start.hidden ? byId("found-title") : start).focus({ preventScroll: true }));
});

// The market map

let isAll = false;
/** @type {MarketMap | null} */
let shown = null;

/** @param {MarketMap} market @param {boolean} hasState */
function drawTable({ vacancies: total, ...market }, hasState) {
  const { skills, general, more } = marketRows({ vacancies: total, ...market }, isAll);
  /** @param {MarketSkill} skill */
  const row = (skill) => {
    const name = el("th", "", skill.name);
    name.scope = "row";
    const fill = el("span");
    fill.style.width = `${barPart(skill.vacancies, total)}%`;
    const bar = el("span", "bar", fill);
    bar.setAttribute("aria-hidden", "true");
    return el("tr", "", name, el("td", "", el("span", "", `${skill.vacancies.toLocaleString("en")} of ${total.toLocaleString("en")}`), bar), hasState ? el("td", skill.state === "backed" ? "good" : skill.state === "not_in_profile" ? "missing" : "", stateText(skill)) : null);
  };
  const head = ["Skill", "Vacancies that ask for it", ...(hasState ? ["You"] : [])].map((text) => {
    const cell = el("th", "", text);
    cell.scope = "col";
    return cell;
  });
  const parts = [el("thead", "", el("tr", "", ...head)), el("tbody", "", ...skills.map(row))];
  if (general.length > 0) {
    const title = el("th", "", "Asked for nearly everywhere, so they say little about a role");
    title.scope = "rowgroup";
    title.colSpan = head.length;
    parts.push(el("tbody", "", el("tr", "", title), ...general.map(row)));
  }
  byId("market-table").replaceChildren(...parts);
  const all = byId("market-all");
  all.hidden = more === 0;
  setText(all, isAll ? "Show only the most asked" : `Show ${more.toLocaleString("en")} more`);
}

/** @param {MarketMap | null} market */
export function drawMarket(market) {
  shown = market;
  byId("market").hidden = !market?.skills;
  if (!market?.skills) return;
  redraw("market", [market, isAll], () => {
    const hasState = market.skills?.some(({ state }) => state !== null) ?? false;
    setText(byId("market-notes"), marketNotes(market));
    byId("market-add").hidden = !hasState;
    setText(byId("market-add"), `“Not in your profile”: ${ADD_SKILL.charAt(0).toLowerCase()}${ADD_SKILL.slice(1)}`);
    drawTable(market, hasState);
  }, "market-all");
}

byId("market-all").addEventListener("click", () => {
  isAll = !isAll;
  drawMarket(shown);
});
