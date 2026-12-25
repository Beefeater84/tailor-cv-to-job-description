// What a group needs next. The skill and the groups page follow it, so the order of the steps is only here.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { groupStatus, openItems, profileDir, readGroup } from "../storage/index.ts";
import { isRerun } from "./match.ts";

export interface NextStep {
  step: "vacancies" | "profile" | "analysis" | "requirements" | "match" | "confirmation" | "cv" | "done";
  /** Why this step, in words. */
  why: string;
  /** The commands to run in `tailor-cv/`; more than one can run side by side. */
  commands: string[];
}

export function nextStep(root: string, groupId: string): NextStep {
  const command = (name: string, id = groupId): string => `npm run ${name} -- ${id}`;
  if (!readGroup(root, groupId)?.vacancy_ids) {
    return { step: "vacancies", why: "the group has no vacancies", commands: [`npm run vacancy:add -- <vacancy.json> ${groupId}`] };
  }
  if (!existsSync(join(profileDir(root), "profile.json"))) {
    return { step: "profile", why: "there is no candidate profile", commands: ["npm run cv:read -- <url-or-path>", 'npm run cv:pdf-prepare -- "<file.pdf>"'] };
  }
  const status = groupStatus(root, groupId);
  const why = (name: string, { state, reasons }: { state: string; reasons: string[] }): string => `${name} is ${state}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}`;
  const waiting = status.analyses.filter(({ state }) => state !== "current");
  if (waiting.length > 0) {
    return {
      step: "analysis",
      why: waiting.map((entry) => why(`the analysis of ${entry.vacancy_id}`, entry)).join("; "),
      commands: waiting.map(({ vacancy_id }) => command("analysis:prepare", vacancy_id)),
    };
  }
  if (status.requirements.state !== "current") {
    return { step: "requirements", why: why("the merge", status.requirements), commands: [command("requirements:prepare")] };
  }
  const { vacancies, group } = openItems(root, groupId);
  const open = group ?? [];
  const corrections = open.filter(({ reason }) => reason === "correction");
  const corrected = `the candidate corrected ${corrections.map(({ item }) => item).join(", ")}; when a correction is about the merge, run ${command("requirements:prepare")} --again first`;
  if (status.match.state !== "current") {
    return { step: "match", why: [why("the match", status.match), ...(corrections.length > 0 ? [corrected] : [])].join("; "), commands: [command("match:prepare")] };
  }

  const others = open.length - corrections.length + vacancies.reduce((sum, { items }) => sum + items.length, 0);
  if (isRerun(root, groupId) && vacancies.length === 0 && open.length > 0 && open.every(({ item }) => item.startsWith("requirements/"))) {
    return {
      step: "match",
      why:
        corrections.length > 0
          ? corrected
          : "the answers changed what was confirmed; the match carries the confirmation over",
      commands: [command("match:prepare")],
    };
  }
  if (others > 0 || status.confirmation.state !== "current") {
    return { step: "confirmation", why: `${others} items wait for the candidate's answer`, commands: [command("group:overview")] };
  }
  if (status.cv.state !== "current") return { step: "cv", why: why("the CV", status.cv), commands: [command("cv:prepare")] };
  return { step: "done", why: "the CV is current", commands: [] };
}
