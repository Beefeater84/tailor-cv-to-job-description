// Writes what a CV reader gives: profile.json and coverage.json, with the guard over an existing profile.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CandidateProfile } from "../contract/index.ts";
import type { CoverageReport } from "../cv-reader/index.ts";
import { writeJsonTogether } from "../storage/index.ts";

/** Throws when the directory has a profile and `force` is not set. */
export function guardProfile(out: string, force: boolean): void {
  const path = join(out, "profile.json");
  if (force || !existsSync(path)) return;
  throw new Error(
    `${path} exists and may hold the candidate's own answers. Use --force to replace it, or --out for another directory.`,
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

/** Writes both files and prints the coverage. Throws when a profile is there and `force` is not set. */
export function writeProfile(
  out: string,
  { profile, coverage, force }: { profile: CandidateProfile; coverage: CoverageReport; force: boolean },
): void {
  const profilePath = join(out, "profile.json");
  const coveragePath = join(out, "coverage.json");
  guardProfile(out, force);
  // The profile comes last: it is never there without its report. It may have appeared since the first check.
  writeJsonTogether(
    [
      { path: coveragePath, value: coverage },
      { path: profilePath, value: profile },
    ],
    () => guardProfile(out, force),
  );
  printCoverage(coverage);
  console.log(profilePath);
  console.log(coveragePath);
}
