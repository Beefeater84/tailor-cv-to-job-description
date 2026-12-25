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

const chosen = () => decodeURIComponent(location.hash.slice(1));
/** What was drawn last, so that an unchanged answer leaves the page alone. */
const drawn = { groups: "", group: "", saved: "" };
/** Requirements whose quotes are open. @type {Set<string>} */
const opened = new Set();

/** @param {string} text */
function say(text) {
  const message = byId("message");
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
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

/** @param {GroupEntry[]} groups */
function drawGroups(groups) {
  byId("groups").replaceChildren(
    ...groups.map(({ id, name, vacancies, next, error }) => {
      const [text, tone] = error ? ["Broken file", "bad"] : (STEPS[next ?? ""] ?? ["", ""]);
      const link = el("a", "", el("span", "group-name", name), el("span", "note", `${vacancies} ${vacancies === 1 ? "vacancy" : "vacancies"}`), badge(text, tone));
      link.href = `#${id}`;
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
      remove.setAttribute("aria-label", `Remove ${title ?? id} from the group`);
      remove.addEventListener("click", () => void act(() => ask(`/api/groups/${groupId}/remove`, { ids: [id] })));
      const state = error ? badge(error, "bad") : analysis === "current" ? null : badge(analysis === "missing" ? "not read yet" : analysis, "warn");
      return el("li", "item", el("div", "", externalLink(title ?? "Title unknown", url), el("span", "note", ` ${company ?? "company unknown"} `), state), remove);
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
  const details = el(
    "details",
    "requirement",
    el("summary", "", el("span", "count", `${count} of ${total}`), el("span", "text", text), badge(priority === "must_have" ? "must-have" : "nice to have"), badge(label, tone)),
    shown_by.length > 0 ? el("p", "", `Shown by: ${shown_by.join(", ")}`) : null,
    missing ? el("p", "", `Missing: ${missing}`) : null,
    el("p", "note", `Must-have in ${must_have_count} of ${count}`),
    ...quotes.map(({ vacancy, quote }) => el("blockquote", "", quote, el("cite", "", vacancy))),
  );
  details.open = opened.has(id);
  details.addEventListener("toggle", () => void (details.open ? opened.add(id) : opened.delete(id)));
  return el("li", "", details);
}

/** @param {GroupView} group */
function drawRequirements({ requirements, vacancies }) {
  const badges = byId("requirements-badges");
  const note = byId("requirements-note");
  if (!requirements) {
    badges.replaceChildren();
    note.textContent = vacancies.length > 0 ? "They are merged when Claude Code runs." : "Add vacancies first.";
    return byId("requirements").replaceChildren();
  }
  const stale = requirements.state !== "current";
  badges.replaceChildren(...(stale ? [badge("stale", "warn")] : []));
  note.textContent = stale ? `Counted over the ${requirements.vacancy_count} vacancies before the change. The group has ${vacancies.length} now.` : requirements.match === "current" ? "" : "The comparison with your profile is out of date.";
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
    const details = el("details", "", el("summary", "", `${title} (${lines.length})`), el("ul", "bullets", ...lines.map((line) => el("li", "", line))));
    return details;
  };
  /** @param {{ quote?: string | null, reason: string | null }} entry */
  const line = ({ quote, reason }) => [quote && `“${quote}”`, reason].filter(Boolean).join(" ");
  return [
    state === "current" ? null : el("p", "note", "The check is about an earlier version of the CV or its files."),
    el("p", "", `Score by the CV rules: ${scores.cv ?? "none"}, by style: ${scores.style ?? "none"}. `, el("span", "note", `It compares versions of this CV and says nothing about your chances.${preliminary ? " Some checks need the PDF." : ""}`)),
    list("Says more than your profile", unbacked.map(line)),
    list("Breaks a rule", fails.map((entry) => `${entry.title}: ${line(entry)}`)),
    list("Questions for you", questions.map(({ reason }) => reason ?? "")),
  ].filter((child) => child !== null);
}

const VERDICTS = /** @type {Record<string, [string, string]>} */ ({ passed: ["passed", "good"], failed: ["breaks an important rule", "bad"], blocked: ["not backed by your profile", "bad"] });

/** @param {GroupView} group */
function drawCv({ id, cv, report, pdf }) {
  const [text, tone] = report && report.state === "current" ? (VERDICTS[report.verdict] ?? ["", ""]) : ["not checked", "warn"];
  byId("cv-badges").replaceChildren(...(cv ? [cv.state === "current" ? badge("current", "good") : badge(cv.state, "warn"), badge(text, tone)] : []));
  byId("cv-note").textContent = !cv ? "There is no CV of this group yet." : cv.state === "current" ? `Written ${new Date(cv.created_at).toLocaleString()}` : `Written ${new Date(cv.created_at).toLocaleString()}. Out of date: ${cv.reasons.join("; ")}.`;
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
  link.href = address;
  link.target = "_blank";
  byId("pdf-link").replaceChildren(...(pdf ? [link, ...(pdf.current ? [] : [" ", badge("not this CV, do not send it", "bad")])] : []));
}

/** @param {GroupView} group */
function drawGroup(group) {
  byId("name").textContent = group.name;
  document.title = `${group.name} – Vacancy groups`;
  const [title, tone] = group.error ? ["A file of the group is broken", "bad"] : (STEPS[group.next?.step ?? ""] ?? ["", ""]);
  const heading = byId("next-title");
  heading.textContent = title;
  heading.className = tone;
  byId("next-why").textContent = group.error ?? group.next?.why ?? "";
  byId("run").hidden = !group.next || ["vacancies", "done"].includes(group.next.step);
  drawVacancies(group);
  drawCv(group);
  drawRequirements(group);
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
    const [list, group, saved] = await Promise.all([ask("/api/groups"), id ? ask(`/api/groups/${encodeURIComponent(id)}`) : null, id ? ask("/api/vacancies") : null]);
    if (own !== round) return;
    const now = { groups: JSON.stringify([list, id]), group: JSON.stringify(group), saved: JSON.stringify([saved, group?.vacancies]) };
    byId("root").textContent = `Data: ${list.root}`;
    if (now.groups !== drawn.groups) drawGroups(list.groups);
    if (group && now.group !== drawn.group) drawGroup(group);
    if (group && now.saved !== drawn.saved) drawSaved(saved, group);
    Object.assign(drawn, now);
    byId("group").hidden = !group;
    byId("start").hidden = Boolean(group);
    if (offline) say("");
    offline = false;
  } catch (error) {
    if (own !== round) return;
    offline = true;
    const lost = error instanceof TypeError || error instanceof DOMException;
    say(lost ? "No connection to the server, the page may be old. Trying again…" : messageOf(error));
  } finally {
    if (own === round && !document.hidden) timer = setTimeout(load, POLL_MS);
  }
}
let offline = false;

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

/** @param {string[]} [urls] */
async function run(urls) {
  const { opened: open, command } = await ask(`/api/groups/${chosen()}/run`, urls ? { urls } : {});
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
  for (const button of buttons) button.disabled = true;
  await act(send);
  for (const button of buttons) button.disabled = false;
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
byId("rename-cancel").addEventListener("click", () => renaming(false));
onSubmit("rename-form", async () => {
  await ask(`/api/groups/${chosen()}/rename`, { name: field("rename-name").value });
  renaming(false);
});
onSubmit("add-saved", () => ask(`/api/groups/${chosen()}/add`, { ids: [field("saved").value] }));
onSubmit("add-urls", async () => {
  await run(field("urls").value.split(/\s+/).filter(Boolean));
  field("urls").value = "";
});
byId("run").addEventListener("click", () => void busy([/** @type {HTMLButtonElement} */ (byId("run"))], () => run()));

addEventListener("hashchange", () => {
  renaming(false);
  opened.clear();
  byId("run-result").hidden = true;
  drawn.group = "";
  drawn.saved = "";
  say("");
  void load();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void load();
});
void load();
