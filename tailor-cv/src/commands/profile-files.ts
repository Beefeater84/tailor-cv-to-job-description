// Writes what a CV reader gives: profile.json and coverage.json, with the guard over an existing profile.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ParseArgsOptionsConfig } from "node:util";
import type { CandidateProfile } from "../contract/index.ts";
import type { CoverageReport } from "../cv-reader/index.ts";
import { answersIn, replaceProfile } from "../storage/index.ts";

/** What to do with a profile that is there: nothing, replace it, or replace it and make the candidate's answers again. */
export interface Replace {
  force: boolean;
  keepAnswers: boolean;
}

export const REPLACE_OPTIONS = {
  force: { type: "boolean", default: false },
  "keep-answers": { type: "boolean", default: false },
} as const satisfies ParseArgsOptionsConfig;

const list = (answers: string[]): string => answers.map((answer) => `\n- ${answer}`).join("");

/** Throws when the directory has a profile and it may not be replaced. The message says what the candidate would lose. */
export function guardProfile(out: string, { force, keepAnswers }: Replace): void {
  const path = join(out, "profile.json");
  if (force || keepAnswers || !existsSync(path)) return;
  const answers = answersIn(out);
  const holds =
    answers === null
      ? "cannot be read, so it is not known what the candidate answered in it. "
      : answers.length > 0
        ? `holds ${answers.length} answers of the candidate:${list(answers)}\n`
        : "holds no answers of the candidate. ";
  throw new Error(
    `${path} exists and ${holds}Use --force to replace it without them, --keep-answers to replace it and make them again, or --out for another directory.`,
  );
}

/** Prints the status of each block and the warnings. */
export function printCoverage(coverage: CoverageReport): void {
  for (const { block, status, units, name } of coverage.blocks) {
    console.log(`${block}  ${status.padEnd(7)}  ${units === null ? "" : String(units)}`.padEnd(24) + name);
  }
  const { unmapped, dropped, warnings } = coverage;
  console.log(`unmapped texts: ${unmapped.length}, dropped: ${dropped.length}, warnings: ${warnings.length}`);
  for (const { place, reason } of dropped) console.error(`dropped: ${place}: ${reason}`);
  for (const warning of warnings) console.error(`warning: ${warning}`);
}

/** Writes both files and prints the coverage and what was lost. Throws when a profile is there and may not be replaced. */
export function writeProfile(
  out: string,
  { profile, coverage, ...replace }: { profile: CandidateProfile; coverage: CoverageReport } & Replace,
): void {
  // The profile may have appeared since the first check.
  const { archived, kept, lost } = replaceProfile(
    out,
    { profile, coverage },
    { keepAnswers: replace.keepAnswers, beforeWrite: () => guardProfile(out, replace) },
  );
  printCoverage(coverage);
  console.log(join(out, "profile.json"));
  console.log(join(out, "coverage.json"));
  if (kept > 0) console.log(`${kept} answers of the candidate made again`);
  if (lost === null) console.error("warning: the old profile could not be read, so it is not known which answers are lost");
  else if (lost.length > 0) console.error(`warning: these answers of the candidate are not in the new profile:${list(lost)}`);
  if (archived !== null) console.log(`The old profile is version ${archived} of the history: profile:restore brings it back`);
}
