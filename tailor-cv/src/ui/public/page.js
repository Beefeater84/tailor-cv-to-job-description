// The groups page: the list on the left, the chosen group on the right. The address holds the group: #<group-id>.
import { badge, byId, el, externalLink } from "./dom.js";

/** @import { GroupEntry, GroupView, RequirementEntry, VacancyEntry } from "../view.ts" */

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

/** The group of the address; it may still be loading, or not exist. Ids have no other characters. */
const chosen = () => /^#([a-z0-9-]+)$/.exec(location.hash)?.[1] ?? "";
/** The group on the screen. Every button works on this one. */
let shown = "";
/** What was drawn last by section, so that an unchanged one is left alone. @type {Map<string, string>} */
const drawn = new Map();
/** Keys of the lists the user has opened. @type {Set<string>} */
const opened = new Set();

/** @param {HTMLElement} element @param {string} key */
function keyed(element, key) {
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
function redraw(section, data, draw, fallback = "name") {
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
function openable(key, className, summary, ...content) {
  const details = el("details", className, keyed(summary, key), ...content);
  details.open = opened.has(key);
  details.addEventListener("toggle", () => void (details.open ? opened.add(key) : opened.delete(key)));
  return details;
}

/** The same text is not written again: a screen reader would say it again. @param {string} text @param {string} [id] */
function say(text, id = "message") {
  const message = byId(id);
  if (message.textContent === text) return;
  message.textContent = text;
  message.hidden = text === "";
}

/**
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
async function ask(path, body) {
  const response = await fetch(path, {
    signal: AbortSignal.timeout(30_000),
    ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.error), { code: response.status });
  return answer;
}

/** @param {GroupEntry[]} groups */
function drawGroups(groups) {
  byId("groups").replaceChildren(
    ...groups.map(({ id, name, vacancies, next, error }) => {
      const [text, tone] = error ? ["Broken file", "bad"] : (STEPS[next ?? ""] ?? ["", ""]);
      const link = el("a", "", el("span", "group-name", name), el("span", "note", `${vacancies} ${vacancies === 1 ? "vacancy" : "vacancies"}`), badge(text, tone));
      link.href = `#${id}`;
      keyed(link, `group:${id}`);
      if (id === chosen()) link.setAttribute("aria-current", "page");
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
      const state = error ? badge(error, "bad") : ["current", "unknown"].includes(analysis) ? null : badge(analysis === "missing" ? "not read yet" : analysis, "warn");
      return el("li", "item", el("div", "", keyed(externalLink(title ?? "Title unknown", url), `vacancy:${id}`), el("span", "note", ` ${company ?? "company unknown"} `), state), remove);
    }),
  );
  if (vacancies.length === 0) byId("vacancies").append(el("li", "note", "No vacancies yet."));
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
  byId("cv-note").textContent = broken.cv ? `cv.json cannot be read: ${broken.cv}` : !cv ? "There is no CV of this group yet." : cv.state === "current" ? `Written ${new Date(cv.created_at).toLocaleString()}` : `Written ${new Date(cv.created_at).toLocaleString()}. ${cv.state === "unknown" ? "Nobody can say whether it is up to date: see the error above." : `Out of date: ${cv.reasons.join("; ")}.`}`;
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

/** @param {GroupView} group */
function drawHead(group) {
  byId("name").textContent = group.name;
  document.title = `${group.name} – Vacancy groups`;
  const [title, tone] = group.error ? ["A file of the group is broken", "bad"] : (STEPS[group.next?.step ?? ""] ?? ["", ""]);
  const heading = byId("next-title");
  heading.textContent = title;
  heading.className = tone;
  byId("next-why").textContent = group.error ?? group.next?.why ?? "";
  byId("run").hidden = !group.next || ["vacancies", "done"].includes(group.next.step);
}

/** Shows a group, or none. @param {GroupView | null} group @param {VacancyEntry[]} saved */
function drawGroup(group, saved) {
  shown = group?.id ?? "";
  byId("group").hidden = !group;
  byId("start").hidden = Boolean(group) || chosen() !== "";
  if (!group) return void (document.title = "Vacancy groups");
  const { id, name, next, error, vacancies, requirements, cv, report, pdf, broken } = group;
  redraw("head", [id, name, next, error], () => drawHead(group));
  for (const section of document.querySelectorAll("#group section:not(#next)")) /** @type {HTMLElement} */ (section).hidden = group.unreadable;
  if (group.unreadable) return;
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
}

let round = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/** Asks the server and draws what has changed. An answer that is older than the last question is dropped. */
async function load() {
  clearTimeout(timer);
  const own = ++round;
  const id = chosen();
  try {
    // A group that is gone must not take the list with it.
    const group = id ? ask(`/api/groups/${id}`).catch((/** @type {{ code?: number }} */ error) => (error.code === 404 || error.code === 400 ? null : Promise.reject(error))) : null;
    const [list, view, saved] = await Promise.all([ask("/api/groups"), group, id ? ask("/api/vacancies") : []]);
    if (own !== round) return;
    byId("root").textContent = `Data: ${list.root}`;
    redraw("groups", [list.groups, id], () => drawGroups(list.groups), "new-name");
    drawGroup(view, saved);
    say(id && !view ? "This group does not exist any more." : "", "connection");
  } catch (error) {
    if (own !== round) return;
    const lost = error instanceof TypeError || error instanceof DOMException;
    say(lost ? "No connection to the server, the page may be old. Trying again…" : messageOf(error), "connection");
  } finally {
    if (own === round && !document.hidden) timer = setTimeout(load, POLL_MS);
  }
}

/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/**
 * Makes a change and shows its result at once.
 * @param {() => Promise<unknown>} change
 */
async function act(change) {
  say("");
  try {
    await change();
  } catch (error) {
    say(messageOf(error));
  }
  await load();
}

/** @param {string} id @param {string[]} [urls] */
async function run(id, urls) {
  const { opened: open, command } = await ask(`/api/groups/${id}/run`, urls ? { urls } : {});
  if (id !== chosen()) return;
  const result = byId("run-result");
  result.replaceChildren(open ? "Claude Code works in its own window. Answer its questions there; this page follows. " : "Run this in the folder of the project: ", open ? "" : el("code", "", command));
  result.hidden = false;
}

/**
 * A form that is sent by script; its buttons rest meanwhile, so that a double click does nothing twice.
 * @param {string} id
 * @param {() => Promise<unknown>} send
 */
function onSubmit(id, send) {
  /** @type {HTMLFormElement} */
  const form = byId(id);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void busy([...form.querySelectorAll("button")], send);
  });
}

/** @param {HTMLButtonElement[]} buttons @param {() => Promise<unknown>} send */
async function busy(buttons, send) {
  // Not `disabled`: that would take the focus from the button.
  if (buttons.some((button) => button.getAttribute("aria-disabled") === "true")) return;
  for (const button of buttons) button.setAttribute("aria-disabled", "true");
  await act(send);
  for (const button of buttons) button.removeAttribute("aria-disabled");
}

/** @param {string} id */
const field = (id) => /** @type {HTMLInputElement} */ (byId(id));

onSubmit("create", async () => {
  const { id } = await ask("/api/groups", { name: field("new-name").value });
  field("new-name").value = "";
  location.hash = id;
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
  await ask(`/api/groups/${shown}/rename`, { name: field("rename-name").value });
  renaming(false);
  byId("rename").focus();
});
onSubmit("add-saved", () => ask(`/api/groups/${shown}/add`, { ids: [field("saved").value] }));
onSubmit("add-urls", async () => {
  await run(shown, field("urls").value.split(/\s+/).filter(Boolean));
  field("urls").value = "";
});
byId("run").addEventListener("click", () => void busy([/** @type {HTMLButtonElement} */ (byId("run"))], () => run(shown)));

addEventListener("hashchange", () => {
  // Nothing of the old group stays: its buttons and drafts would seem to be about the new one.
  shown = "";
  byId("group").hidden = true;
  byId("start").hidden = chosen() !== "";
  renaming(false);
  opened.clear();
  drawn.clear();
  field("urls").value = "";
  byId("run-result").hidden = true;
  say("");
  void load();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void load();
});
void load();
