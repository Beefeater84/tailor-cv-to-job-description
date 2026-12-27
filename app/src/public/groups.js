// The groups page: the list on the left, the chosen group on the right. The address holds the group: /groups/<group-id>.
import { badge, byId, el, externalLink } from "./dom.js";
import { showFound } from "./found-list.js";
import { analysisWords, changedWords, nextWords } from "./group-view.js";
import { ask, busy, chosen, field, keyed, messageOf, onChange, onSubmit, openable, redraw, say } from "./groups-dom.js";
import { drawSearch } from "./search-panel.js";
import { counted, isUnread } from "./search-view.js";

/** @import { GroupEntry, GroupView, RequirementEntry, VacancyEntry } from "../../../tailor-cv/src/groups/index.ts" */
/** @import { SearchView } from "../search.ts" */

const POLL_MS = 2000;
const STEPS = /** @type {Record<string, [string, string]>} */ ({
  vacancies: ["Add a vacancy", ""],
  profile: ["Your profile is missing", "warn"],
  analysis: ["Vacancies to read", "warn"],
  requirements: ["Requirements to merge", "warn"],
  match: ["Profile to compare", "warn"],
  confirmation: ["Waits for your answers", "warn"],
  cv: ["CV to write", "warn"],
  check: ["CV to check", "warn"],
  rewrite: ["CV to repair", "warn"],
  humanize: ["Wording to repair", "warn"],
  pdf: ["PDF to make", "warn"],
  blocked: ["CV blocked: it needs a fact from you", "bad"],
  done: ["Ready", "good"],
});
const MATCH = /** @type {Record<string, [string, string]>} */ ({ covered: ["in your profile", "good"], partial: ["partly", "warn"], gap: ["gap", "bad"] });

/** @param {GroupEntry[]} groups */
function drawGroups(groups) {
  byId("groups").replaceChildren(
    ...groups.map(({ id, name, vacancies, next, error }) => {
      const [text, tone] = error ? ["Broken file", "bad"] : (STEPS[next ?? ""] ?? ["", ""]);
      const link = el("a", "", el("span", "group-name", name), el("span", "note", counted(vacancies, "vacancy", "vacancies")), badge(text, tone));
      link.href = `/groups/${id}`;
      keyed(link, `group:${id}`);
      if (id === chosen) link.setAttribute("aria-current", "page");
      return el("li", "", link);
    }),
  );
}

/** @param {GroupView} group */
function drawVacancies({ id: groupId, vacancies }) {
  byId("vacancies").replaceChildren(
    ...vacancies.map(({ id, title, company, url, analysis, error }) => {
      const remove = el("button", "", "Remove");
      remove.type = "button";
      keyed(remove, `remove:${id}`);
      remove.setAttribute("aria-label", `Remove ${title ?? id} from the group`);
      remove.addEventListener("click", () => void busy([remove], () => ask(`/api/groups/${groupId}/remove`, { ids: [id] })));
      const words = analysisWords(analysis);
      const state = error ? badge(error, "bad") : words && badge(words, "warn");
      return el("li", "item", el("div", "", keyed(externalLink(title ?? "Title unknown", url), `vacancy:${id}`), el("span", "note", ` ${company ?? "company unknown"} `), state), remove);
    }),
  );
  if (vacancies.length === 0) byId("vacancies").append(el("li", "note", "No vacancies yet."));
  byId("many").textContent = `There are ${vacancies.length} vacancies here. A CV works best for 3 to 5 similar ones: think about a second group for the others.`;
  byId("many").hidden = vacancies.length <= 5;
}

/**
 * @param {RequirementEntry} requirement
 * @param {number} total
 */
function requirementItem({ id, text, priority, count, must_have_count, status, missing, shown_by, quotes }, total) {
  const [label, tone] = MATCH[status ?? ""] ?? ["not compared", ""];
  const details = openable(
    `requirement:${id}`,
    "requirement",
    el("summary", "", el("span", "count", `${count} of ${total}`), el("span", "text", text), badge(priority === "must_have" ? "must-have" : "nice to have"), badge(label, tone)),
    shown_by.length > 0 ? el("p", "", `Shown by: ${shown_by.join(", ")}`) : null,
    missing ? el("p", "", `Missing: ${missing}`) : null,
    el("p", "note", `Must-have in ${must_have_count} of ${count}`),
    ...quotes.map(({ vacancy, quote }) => el("blockquote", "", quote, el("cite", "", vacancy))),
  );
  return el("li", "", details);
}

/** @param {GroupView} group */
function drawRequirements({ requirements, vacancies, broken }) {
  const badges = byId("requirements-badges");
  const note = byId("requirements-note");
  if (!requirements) {
    badges.replaceChildren();
    note.textContent = broken.requirements ? `requirements.json cannot be read: ${broken.requirements}` : vacancies.length > 0 ? "They are merged when Claude Code runs." : "Add vacancies first.";
    return byId("requirements").replaceChildren();
  }
  const { state } = requirements;
  badges.replaceChildren(...(state === "current" ? [] : [badge(state, "warn")]));
  note.textContent = state === "unknown" ? "Nobody can say whether they are up to date: see the error above." : state !== "current" ? `Counted over the ${requirements.vacancy_count} vacancies before the change. The group has ${vacancies.length} now.` : requirements.match === "current" ? "" : "The comparison with your profile is out of date.";
  byId("requirements").replaceChildren(...requirements.list.map((entry) => requirementItem(entry, requirements.vacancy_count)));
}

/** @param {{ text: string }[] | null} lines */
const bullets = (lines) => (lines ? el("ul", "bullets", ...lines.map(({ text }) => el("li", "", text))) : null);

/** @param {NonNullable<GroupView["cv"]>["content"]} cv */
function cvText({ header, summary, competencies, skills, experience, projects, education, hobbies }) {
  /** @param {{ start: string, end: string } | null} period */
  const dates = (period) => (period ? `${period.start} – ${period.end}` : "");
  /** @param {string} title @param {(Node | string | null)[]} content */
  const part = (title, ...content) => (content.some((child) => child) ? [el("h5", "", title), ...content] : []);
  const { city, time_zone, work_format } = header.location;
  return [
    el("h4", "", `${header.name}, ${header.title.text}`),
    el("p", "note", [city, time_zone, work_format].filter(Boolean).join(" · ")),
    ...part("Summary", bullets(summary)),
    ...part("Areas of work", (competencies ?? []).map(({ text }) => text).join(", ")),
    ...part("Skills", (skills ?? []).map(({ text }) => text).join(", ")),
    ...part(
      "Experience",
      ...(experience ?? []).flatMap((entry) =>
        entry.type === "line"
          ? [el("p", "", `${entry.text} ${dates(entry.period)}`)]
          : [el("p", "", el("strong", "", entry.company), ` ${entry.positions.map(({ title, period }) => `${title}, ${dates(period)}`).join("; ")}`), entry.intro && el("p", "", entry.intro.text), bullets(entry.bullets)],
      ),
    ),
    ...part("Projects", ...(projects ?? []).flatMap(({ name, period, intro, bullets: lines }) => [el("p", "", el("strong", "", name), ` ${dates(period)}`), el("p", "", intro.text), bullets(lines)])),
    ...part("Education", ...(education ?? []).map(({ title, institution, year }) => el("p", "", [title, institution, year].filter(Boolean).join(", ")))),
    ...part("Hobbies", bullets(hobbies)),
  ].filter((child) => child !== null);
}

/** @param {NonNullable<GroupView["report"]>} report */
function reportParts({ state, scores, preliminary, unbacked, fails, questions }) {
  /** @param {string} title @param {string[]} lines */
  const list = (title, lines) => {
    if (lines.length === 0) return null;
    return openable(`report:${title}`, "", el("summary", "", `${title} (${lines.length})`), el("ul", "bullets", ...lines.map((line) => el("li", "", line))));
  };
  /** @param {{ quote?: string | null, reason: string | null }} entry */
  const line = ({ quote, reason }) => [quote && `“${quote}”`, reason].filter(Boolean).join(" ");
  return [
    ["current", "unknown"].includes(state) ? null : el("p", "note", "The check is about an earlier version of the CV or its files."),
    el("p", "", `Score by the CV rules: ${scores.cv ?? "none"}, by style: ${scores.style ?? "none"}. `, el("span", "note", `It compares versions of this CV and says nothing about your chances.${preliminary ? " Some checks need the PDF." : ""}`)),
    list("Says more than your profile", unbacked.map(line)),
    list("Breaks a rule", fails.map((entry) => `${entry.title}: ${line(entry)}`)),
    list("Questions for you", questions.map(({ reason }) => reason ?? "")),
  ].filter((child) => child !== null);
}

const VERDICTS = /** @type {Record<string, [string, string]>} */ ({ passed: ["passed", "good"], failed: ["breaks an important rule", "bad"], blocked: ["not backed by your profile", "bad"] });

/** @param {GroupView} group */
function drawCv({ id, cv, report, pdf, broken }) {
  const [text, tone] = report && report.state === "current" ? (VERDICTS[report.verdict] ?? ["", ""]) : ["not checked", "warn"];
  byId("cv-badges").replaceChildren(...(cv ? [cv.state === "current" ? badge("current", "good") : badge(cv.state, "warn"), badge(text, tone)] : []));
  byId("cv-note").textContent = broken.cv ? `cv.json cannot be read: ${broken.cv}` : !cv ? "There is no CV of this group yet." : cv.state === "current" ? `Written ${new Date(cv.created_at).toLocaleString()}` : `Written ${new Date(cv.created_at).toLocaleString()}. ${cv.state === "unknown" ? "Nobody can say whether it is up to date: see the error above." : `Out of date: ${changedWords(cv.reasons)}`}`;
  byId("report").replaceChildren(...(cv && report ? reportParts(report) : []));
  byId("cv-text").replaceChildren(...(cv ? cvText(cv.content) : []));
  byId("cv-text-box").hidden = !cv;

  /** @type {HTMLIFrameElement} */
  const frame = byId("pdf");
  const address = pdf ? `/groups/${id}/CV.pdf?${pdf.version}` : "";
  frame.hidden = !pdf?.current;
  // Another address loads the file again; the same one keeps the place the reader is at.
  if (frame.hidden) frame.removeAttribute("src");
  else if (frame.getAttribute("src") !== address) frame.src = address;
  const link = el("a", "", pdf?.current ? "Open the PDF" : "Open the PDF of an earlier version");
  keyed(link, "pdf");
  link.href = address;
  link.target = "_blank";
  byId("pdf-link").replaceChildren(...(pdf ? [link, ...(pdf.current ? [] : [" ", badge("not this CV, do not send it", "bad")])] : []));
}

/** What an empty group needs, by the state of its search. @param {SearchView | null} search */
function emptyGroupWhy(search) {
  if (search && search.found.new > 0) return `${counted(search.found.new, "found vacancy waits", "found vacancies wait")} below. Take the ones that fit: a CV works best for 3 to 5 similar ones.`;
  return "The CV is written for the vacancies of this group. 3 to 5 similar ones work best.";
}

/** @param {GroupView} group @param {SearchView | null} search */
function drawHead(group, search) {
  byId("name").textContent = group.name;
  document.title = `${group.name} – Vacancy groups`;
  const [title, tone] = group.error ? ["A file of the group is broken", "bad"] : (STEPS[group.next?.step ?? ""] ?? ["", ""]);
  const heading = byId("next-title");
  heading.textContent = title;
  heading.className = tone;
  const isEmpty = !group.error && group.next?.step === "vacancies";
  byId("next-why").textContent = isEmpty ? emptyGroupWhy(search) : (group.error ?? nextWords(group));
  byId("ways").hidden = !isEmpty;
  byId("run").hidden = !group.next || ["vacancies", "done"].includes(group.next.step);
}

/** Shows a group, or none. @param {GroupView | null} group @param {VacancyEntry[]} saved @param {SearchView | null} search */
function drawGroup(group, saved, search) {
  byId("group").hidden = !group;
  byId("start").hidden = chosen !== "";
  if (!group) return void (document.title = "Vacancy groups");
  const { id, name, next, error, vacancies, requirements, cv, report, pdf, broken } = group;
  redraw("head", [id, name, next, error, vacancies.map(({ analysis }) => analysis), requirements?.match, cv?.reasons, report !== null, vacancies.length === 0 && search?.found.new], () => drawHead(group, search));
  for (const section of document.querySelectorAll("#group section:not(#next, #found-section)")) /** @type {HTMLElement} */ (section).hidden = group.unreadable;
  if (group.unreadable) return void (byId("found-section").hidden = true);
  redraw("vacancies", [id, vacancies], () => drawVacancies(group), "vacancies-title");
  redraw("requirements", [id, requirements, broken, vacancies.length], () => drawRequirements(group));
  redraw("cv", [id, cv, report, pdf, broken], () => drawCv(group));
  redraw("saved", [id, saved, vacancies], () => drawSaved(saved, group), "vacancies-title");
}

/** @param {VacancyEntry[]} saved @param {GroupView} group */
function drawSaved(saved, group) {
  const free = saved.filter(({ id, error }) => !error && !group.vacancies.some((vacancy) => vacancy.id === id));
  /** @type {HTMLSelectElement} */
  const select = byId("saved");
  const before = select.value;
  select.replaceChildren(
    ...free.map(({ id, title, company }) => {
      const option = el("option", "", `${title ?? "Title unknown"}, ${company ?? "company unknown"}`);
      option.value = id;
      return option;
    }),
  );
  if (free.some(({ id }) => id === before)) select.value = before;
  byId("add-saved").hidden = free.length === 0;
  byId("no-saved").hidden = free.length > 0;
}

let round = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/** Asks the server and draws what has changed. An answer that is older than the last question is dropped. */
async function load() {
  clearTimeout(timer);
  const own = ++round;
  const id = chosen;
  try {
    // A group that is gone must not take the list with it.
    const group = id ? ask(`/api/groups/${id}`).catch((/** @type {{ code?: number }} */ error) => (error.code === 404 || error.code === 400 ? null : Promise.reject(error))) : null;
    // The search has its own database: when that cannot be read, the rest of the page still works.
    const search = id ? ask(`/api/groups/${id}/search`).catch((/** @type {{ code?: number, message: string }} */ error) => (error.code ? error.message : Promise.reject(error))) : null;
    const [list, view, saved, state] = await Promise.all([ask("/api/groups"), group, id ? ask("/api/vacancies") : [], search]);
    if (own !== round) return;
    /** @type {SearchView | null} */
    const searchView = typeof state === "string" ? null : state;
    byId("root").textContent = `Data: ${list.root}`;
    redraw("groups", [list.groups, id], () => drawGroups(list.groups), "new-name");
    drawGroup(view, saved, searchView);
    if (view && !view.unreadable) {
      if (searchView) showLoss(searchView.runs.some(isUnread));
      await drawSearch(searchView, typeof state === "string" ? state : "");
      await showFound(searchView);
      if (own !== round) return;
    }
    say(id && !view ? "This group does not exist any more." : "", "connection");
  } catch (error) {
    if (own !== round) return;
    const lost = error instanceof TypeError || error instanceof DOMException;
    say(lost ? "No connection to the server, the page may be old. Trying again…" : messageOf(error), "connection");
  } finally {
    if (own === round && !document.hidden) timer = setTimeout(load, POLL_MS);
  }
}

/** @param {string[]} [urls] */
async function run(urls) {
  const { opened: open, command } = await ask(`/api/groups/${chosen}/run`, urls ? { urls } : {});
  const result = byId("run-result");
  result.replaceChildren(open ? "Claude Code works in its own window. Answer its questions there; this page follows. " : "Run this in the folder of the project: ", open ? "" : el("code", "", command));
  result.hidden = false;
}

onSubmit("create", async () => {
  const { id } = await ask("/api/groups", { name: field("new-name").value });
  field("new-name").value = "";
  location.assign(`/groups/${id}`);
});
/** @param {boolean} open */
function renaming(open) {
  byId("rename-form").hidden = !open;
  byId("rename").hidden = open;
  byId("name").hidden = open;
}
byId("rename").addEventListener("click", () => {
  field("rename-name").value = byId("name").textContent ?? "";
  renaming(true);
  field("rename-name").select();
});
byId("rename-cancel").addEventListener("click", () => {
  renaming(false);
  byId("rename").focus();
});
onSubmit("rename-form", async () => {
  await ask(`/api/groups/${chosen}/rename`, { name: field("rename-name").value });
  renaming(false);
  byId("rename").focus();
});
onSubmit("add-saved", () => ask(`/api/groups/${chosen}/add`, { ids: [field("saved").value] }));
onSubmit("add-urls", async () => {
  await run(field("urls").value.split(/\s+/).filter(Boolean));
  field("urls").value = "";
});
/** Says that paid results are lost with the group, and asks to accept that. @param {boolean} isLost */
function showLoss(isLost) {
  byId("delete-loss").hidden = !isLost;
}
/** @param {boolean} open */
function deleting(open) {
  byId("delete-form").hidden = !open;
  byId("delete").hidden = open;
}
byId("delete").addEventListener("click", () => {
  field("delete-name").value = "";
  field("delete-accept").checked = false;
  byId("delete-expected").textContent = byId("name").textContent;
  deleting(true);
  byId("delete-name").focus();
});
byId("delete-cancel").addEventListener("click", () => {
  deleting(false);
  byId("delete").focus();
});
onSubmit("delete-form", async () => {
  try {
    await ask(`/api/groups/${chosen}/delete`, { name: field("delete-name").value, lose_results: !byId("delete-loss").hidden && field("delete-accept").checked });
  } catch (error) {
    // The page of a broken group does not show its searches, so only the server knows of the results.
    if (/** @type {{ details?: { unread_results?: boolean } }} */ (error).details?.unread_results) showLoss(true);
    throw error;
  }
  location.assign("/");
});
for (const way of document.querySelectorAll("#ways a")) {
  way.addEventListener("click", (event) => {
    event.preventDefault();
    const wanted = /** @type {HTMLElement} */ (way).dataset.field;
    if (!wanted) return void byId("search-title").focus();
    /** @type {HTMLDetailsElement} */ (byId("add")).open = true;
    const target = byId(wanted);
    target.scrollIntoView({ block: "center" });
    (target.checkVisibility() ? target : byId("urls")).focus();
  });
}
byId("run").addEventListener("click", () => void busy([/** @type {HTMLButtonElement} */ (byId("run"))], () => run()));

// The page had the group behind a # before: such a bookmark still works.
const old = /^#([a-z0-9-]+)$/.exec(location.hash)?.[1];
if (old && location.pathname === "/") location.replace(`/groups/${old}`);

onChange(load);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void load();
});
void load();
