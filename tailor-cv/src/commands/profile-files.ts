// Writes what a CV reader gives: profile.json and coverage.json, with the guard over an existing profile.
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serializeProfile } from "../contract/index.ts";
import type { CandidateProfile } from "../contract/index.ts";
import type { CoverageReport } from "../cv-reader/index.ts";

/** `data/` at the root of the repository, in .gitignore. */
export const DATA_DIR = fileURLToPath(new URL("../../../data/", import.meta.url));
export const PROFILE_DIR = join(DATA_DIR, "profile");

/** Throws when the directory has a profile and `force` is not set. */
export async function guardProfile(out: string, force: boolean): Promise<void> {
  const path = join(out, "profile.json");
  const exists = await access(path).then(
    () => true,
    () => false,
  );
  if (force || !exists) return;
  throw new Error(
    `${path} exists and may hold the candidate's own answers. Use --force to replace it, or --out for another directory.`,
  );
}

/** Writes the files so that a failure leaves none of them half written: first beside their places, then by renaming, in the given order. */
async function writeTogether(files: { path: string; text: string }[], beforeRename: () => Promise<void>): Promise<void> {
  const parts = files.map(({ path, text }) => ({ path, text, temporary: `${path}.${process.pid}.tmp` }));
  try {
    for (const { temporary, text } of parts) await writeFile(temporary, text);
    await beforeRename();
    for (const { temporary, path } of parts) await rename(temporary, path);
  } finally {
    for (const { temporary } of parts) await rm(temporary, { force: true });
  }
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
export async function writeProfile(
  out: string,
  options: { profile: CandidateProfile; coverage: CoverageReport; force: boolean },
): Promise<void> {
  const { profile, coverage, force } = options;
  const profilePath = join(out, "profile.json");
  const coveragePath = join(out, "coverage.json");
  await guardProfile(out, force);
  await mkdir(out, { recursive: true });
  // The profile comes last: it is never there without its report. It may have appeared since the first check.
  await writeTogether(
    [
      { path: coveragePath, text: `${JSON.stringify(coverage, null, 2)}\n` },
      { path: profilePath, text: serializeProfile(profile) },
    ],
    () => guardProfile(out, force),
  );
  printCoverage(coverage);
  console.log(profilePath);
  console.log(coveragePath);
}
