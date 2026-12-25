// Helpers for tests of the validator: a judge that passes everything but what the test names, and a stored CV with changes.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cvDraft } from "../contract/index.ts";
import type { CheckResult, CvReport, TailoredCv } from "../contract/index.ts";
import { readCv, readReport, saveCv } from "../storage/index.ts";
import { GROUP } from "../storage/testing.ts";
import type { Loose } from "../storage/testing.ts";
import type { ByCode, Prepared } from "../writer/step.ts";
import { valueAt } from "./text.ts";
import { acceptCheck, prepareCheck } from "./index.ts";

/** A verdict the judge gives instead of a pass. `place` may be the start of the place. */
export interface Planted {
  rule: string | null;
  place: string;
  result?: CheckResult;
  quote?: string | null;
  reason?: string;
}

export const input = (dir: string, file: string): Loose => JSON.parse(readFileSync(join(dir, file), "utf8"));
export const answer = (dir: string, output: unknown): void =>
  writeFileSync(join(dir, "result.json"), JSON.stringify({ agent: { model: "test-model", input_tokens: null, output_tokens: null }, output }));

/** The first text under a value, to quote it. */
function firstText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return null;
  if ("text" in value && typeof value.text === "string") return value.text;
  for (const child of Object.values(value)) {
    const text = firstText(child);
    if (text) return text;
  }
  return null;
}

/** The verdicts on the open checks of a work folder. */
export function verdicts(dir: string, planted: Planted[] = []): Loose[] {
  const cv = input(dir, "cv.json");
  return (input(dir, "checks.json") as { rule: string | null; place: string; results: CheckResult[] }[]).map(({ rule, place }) => {
    const bad = planted.find((entry) => entry.rule === rule && place.startsWith(entry.place));
    const text = place.startsWith("/") ? firstText(rule === null && place === "/header/location" ? cv.header.location : valueAt(cv, place.replace(/#.*$/, ""))) : null;
    if (!bad) return { rule, place, result: "pass", quote: text, reason: "Holds." };
    return { rule, place, result: bad.result ?? "fail", quote: bad.quote === undefined ? text : bad.quote, reason: bad.reason ?? "Planted." };
  });
}

/** Runs the check to its report. */
export async function check(root: string, planted: Planted[] = []): Promise<CvReport> {
  const step: Prepared | ByCode = await prepareCheck(root, GROUP);
  if (step.state === "done") return readReport(root, GROUP) as CvReport;
  answer(step.dir, { verdicts: verdicts(step.dir, planted) });
  return acceptCheck(root, step.dir);
}

/** Saves the example CV with changes as a new CV. */
export function changeCv(root: string, change: (draft: Loose) => void): void {
  const draft = structuredClone(cvDraft(readCv(root, GROUP) as TailoredCv));
  change(draft);
  saveCv(root, GROUP, draft);
}
