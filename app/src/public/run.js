// The page of one run: its state, folder path and files.
import { byId, el, keepFocus, poll, reconcile, setText } from "./dom.js";
import { setStatus, setUrl, urlLink } from "./runs-dom.js";
import { extractionLabel, formatDate, formatSize, ruleLabel } from "./runs-view.js";

/** @import { RunDetails } from "../../../vacancy-reader/src/run-view/index.ts" */

const id = decodeURIComponent(location.pathname.split("/")[2] ?? "");

/** The files a reader looks for first; the others follow by name. */
const FILE_ORDER = ["vacancy.md", "vacancy.json", "status.json", "page.html", "worker.log"];

/** @param {string} name */
function fileRank(name) {
  const index = FILE_ORDER.indexOf(name);
  return index === -1 ? FILE_ORDER.length : index;
}

const url = urlLink();
byId("url").append(url);
document.title = `${id} – Vacancy reader runs`;
setText(byId("title"), id);

// Back to the list with the filters it had.
if (document.referrer) {
  const from = new URL(document.referrer);
  if (from.origin === location.origin && from.pathname === "/runs") {
    /** @type {HTMLAnchorElement} */ (byId("back")).href = `/runs${from.search}`;
  }
}

/** @param {RunDetails} details */
function render({ run, folder, files }) {
  setStatus(byId("status"), run.status);
  setUrl(url, run.url, run.link);
  setText(byId("site"), run.site);
  setText(byId("rule"), ruleLabel(run));
  setText(byId("extraction"), extractionLabel(run));
  setText(byId("created"), formatDate(run.createdAt));
  setText(byId("finished"), run.finishedAt ? formatDate(run.finishedAt) : "–");
  setText(byId("http"), run.httpStatus === null ? "–" : String(run.httpStatus));
  const errors = { "fetch-error": run.error, "extraction-error": run.extraction?.error };
  for (const [name, error] of Object.entries(errors)) {
    setText(byId(name), error ?? "");
    byId(`${name}-row`).hidden = !error;
  }
  setText(byId("folder"), folder);
  byId("copy").hidden = false;

  const sorted = files.toSorted((a, b) => fileRank(a.name) - fileRank(b.name) || a.name.localeCompare(b.name));
  reconcile(
    byId("files"),
    sorted,
    (file) => file.name,
    (file) => {
      const link = el("a", "", file.name);
      link.href = `/runs/${encodeURIComponent(id)}/files/${encodeURIComponent(file.name)}`;
      const note = file.name === "page.html" ? "HTML source, shown as text" : "";
      return el("li", "", link, el("span", "note", note), el("span", "size"), el("time"));
    },
    (row, file) => {
      setText(/** @type {HTMLElement} */ (row.querySelector(".size")), formatSize(file.size));
      setText(/** @type {HTMLElement} */ (row.querySelector("time")), formatDate(file.modifiedAt));
    },
  );
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let copied;
byId("copy").addEventListener("click", async () => {
  let message = "Copied";
  try {
    await navigator.clipboard.writeText(byId("folder").textContent ?? "");
  } catch {
    message = "Copy failed, select the path instead";
  }
  setText(byId("copy-result"), message);
  clearTimeout(copied);
  copied = setTimeout(() => setText(byId("copy-result"), ""), 3000);
});

poll(`/api/runs/${encodeURIComponent(id)}`, (data) => keepFocus(() => render(data)));
