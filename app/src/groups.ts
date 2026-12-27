// The vacancy groups: what the page shows, the changes of a group, and Claude Code started for it. Creating and deleting
// are in `group-life.ts`.
import { groupEntries, groupView, openTerminal, prepareLaunch, rankingLaunch, readGroupPdf, vacancyEntries, vacancyUrls } from "../../tailor-cv/src/groups/index.ts";
import type { Launch } from "../../tailor-cv/src/groups/index.ts";
import { addToGroup, readProfile, removeFromGroup, renameGroup } from "../../tailor-cv/src/storage/index.ts";
import { HttpError, asset, send, sendJson } from "./http.ts";
import type { Readings } from "./readings.ts";
import type { Call, Route } from "./router.ts";

export interface GroupOptions {
  root: string;
  /** Opens the terminal; false when the user has to run the command. Tests give their own. */
  open?: (root: string, launch: Launch) => Promise<boolean>;
}

export function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length > 200) throw new HttpError(400, `"${name}" must be a text of at most 200 characters`);
  return value;
}

export function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((id) => typeof id === "string")) throw new HttpError(400, `"ids" must be a list of vacancy ids`);
  return value;
}

/** A change of one group. It answers with what the change gives, or with an empty object. */
export function groupChange(action: string, change: (groupId: string, body: Call["body"]) => unknown): Route {
  return {
    method: "POST",
    path: `/api/groups/:id/${action}`,
    handle: async (response, { params: { id = "" }, body }) => sendJson(response, 200, (await change(id, body)) ?? {}),
  };
}

export function groupRoutes({ root, open = openTerminal }: GroupOptions, readings: Readings): Route[] {
  return [
    asset("/", "groups.html"),
    // The page itself says when there is no such group, and still shows the others.
    asset("/groups/:id", "groups.html"),
    asset("/assets/groups.css", "groups.css"),
    asset("/assets/groups.js", "groups.js"),
    asset("/assets/groups-dom.js", "groups-dom.js"),
    { method: "GET", path: "/api/vacancies", handle: (response) => sendJson(response, 200, vacancyEntries(root)) },
    { method: "GET", path: "/api/groups", handle: (response) => sendJson(response, 200, { root, groups: groupEntries(root) }) },
    { method: "GET", path: "/api/groups/:id", handle: (response, { params: { id = "" } }) => sendJson(response, 200, groupView(root, id)) },
    {
      method: "GET",
      path: "/groups/:id/CV.pdf",
      handle(response, { params: { id = "" } }) {
        const pdf = readGroupPdf(root, id);
        if (!pdf) throw new HttpError(404, "The group has no PDF");
        // Shown in a frame of the page; the viewer of the browser needs a policy without `default-src 'none'`.
        send(response, 200, "application/pdf", pdf, { "Content-Security-Policy": "frame-ancestors 'self'", "Content-Disposition": `inline; filename="CV-${id}.pdf"` });
      },
    },
    groupChange("rename", (id, { name }) => void renameGroup(root, id, text(name, "name"))),
    groupChange("add", (id, body) => void addToGroup(root, id, ids(body.ids))),
    groupChange("remove", (id, body) => void removeFromGroup(root, id, ids(body.ids))),
    groupChange("run", async (id, { urls }) => {
      const launch = prepareLaunch(root, id, vacancyUrls(urls));
      return { opened: await open(root, launch), command: launch.command };
    }),
    // Claude Code reads the best found vacancies: it uses the subscription of the user.
    groupChange("assess", async (id, { wanted = 0, after }) => {
      const launch = rankingLaunch(root, id);
      if (!readProfile(root)) throw new HttpError(409, "There is no profile yet. Read your CV into the profile first");
      if (typeof wanted !== "number" || !Number.isInteger(wanted) || wanted < 0) throw new HttpError(400, `"wanted" must be a whole number`);
      readings.start(id, wanted, after);
      try {
        return { opened: await open(root, launch), command: launch.command };
      } catch (error) {
        readings.forget(id);
        throw error;
      }
    }),
    groupChange("assess/closed", (id) => readings.forget(id)),
  ];
}
