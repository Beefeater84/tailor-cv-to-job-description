// The words of the page for the next step of a group and for results that are out of date. The program says them with
// ids, files and commands, for Claude Code. No DOM, so it is tested in Node.
import { READ_CV } from "./rank-view.js";
import { counted, listed } from "./search-view.js";

/** @import { GroupView } from "../../../tailor-cv/src/groups/index.ts" */

const ANALYSIS = /** @type {Record<string, string>} */ ({ missing: "not read yet", stale: "changed since it was read", broken: "has to be read again" });

/** What is to do for a vacancy of the group; null when nothing is, or nobody can say. @param {GroupView["vacancies"][number]["analysis"]} state */
export const analysisWords = (state) => ANALYSIS[state] ?? null;

/** @param {GroupView["vacancies"]} vacancies */
function toRead(vacancies) {
  const count = (/** @type {string} */ state) => vacancies.filter(({ analysis }) => analysis === state).length;
  const [missing, stale, broken] = [count("missing"), count("stale"), count("broken")];
  /** @param {number} number @param {string} one @param {string} many */
  const part = (number, one, many) => (number > 0 ? `${counted(number, "vacancy", "vacancies")} ${number === 1 ? one : many}.` : "");
  return [part(missing, "is not read yet", "are not read yet"), part(stale, "has changed since it was read", "have changed since they were read"), part(broken, "has to be read again", "have to be read again")].filter(Boolean).join(" ") || "There are vacancies to read.";
}

/** Why the next step of a group is needed. @param {GroupView} group */
export function nextWords({ next, vacancies, requirements, cv, report }) {
  if (!next) return "";
  const number = Number(/^(\d+) /.exec(next.why)?.[1] ?? 0);
  switch (next.step) {
    case "vacancies":
      return "The group has no vacancies yet.";
    case "profile":
      return `There is no profile yet. ${READ_CV}`;
    case "analysis":
      return toRead(vacancies);
    case "requirements":
      return requirements ? "The vacancies have changed since their requirements were put together." : "The requirements of the vacancies are not put together yet.";
    case "match":
      if (requirements?.match === "current") return "Your answers are not taken into the comparison with your profile yet.";
      return requirements?.match === "stale" ? "The requirements or your profile have changed since they were compared." : "The requirements are not compared with your profile yet.";
    case "confirmation":
      return number > 0 ? `${counted(number, "point waits", "points wait")} for your answer.` : "The comparison with your profile waits for your answer.";
    case "cv":
      return cv ? changedWords(cv.reasons) : "The CV is not written yet.";
    case "check":
      return report ? "The CV has changed since it was checked." : "The CV is not checked yet.";
    case "rewrite":
      return `The check found ${counted(number, "place")} to rewrite.`;
    case "humanize":
      return `The check found ${counted(number, "place")} where the wording can be better.`;
    case "blocked":
      return `${counted(number, "text")} of the CV ${number === 1 ? "is" : "are"} not backed by your profile, so no PDF is made.`;
    case "pdf":
      return "The CV is checked and can be printed.";
    case "done":
      return /passed/.test(next.why) ? "The CV is checked, and its PDF is ready." : "The CV is checked and its PDF is ready, but an important rule is still broken. See the CV below.";
  }
}

const PARTS = /** @type {[RegExp, string][]} */ ([
  [/^the list of vacancies/, "the list of vacancies"],
  [/^(?:the analysis of|vacancy|requirements\.json|match\.json)/, "the requirements"],
  [/^the candidate profile/, "your profile"],
  [/^confirmation\.json|wait for the candidate/, "your answers"],
]);

/** What has changed since the CV was written. @param {string[]} reasons */
export function changedWords(reasons) {
  const parts = PARTS.filter(([sign]) => reasons.some((reason) => sign.test(reason))).map(([, name]) => name);
  if (parts.length === 0) return "Something it was made from has changed since.";
  const text = listed(parts);
  const isOne = parts.length === 1 && /^the list|^your profile/.test(text);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${isOne ? "has" : "have"} changed since.`;
}
