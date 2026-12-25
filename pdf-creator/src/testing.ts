// CVs of invented candidates for the tests.
import { readFileSync } from "node:fs";
import type { Job, TailoredCv } from "./cv.ts";

const EXAMPLE = new URL("../../tailor-cv/contract/examples/data/groups/senior-frontend-shops/cv.json", import.meta.url);

/** The example of the tailored CV contract, a fresh copy. */
export function exampleCv(): TailoredCv {
  return JSON.parse(readFileSync(EXAMPLE, "utf8")) as TailoredCv;
}

export const toBytes = (cv: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(cv));

/** A line as the contract wants it: with the profile units it comes from. */
export function line(text: string): { text: string } {
  return { text, units: ["person"], requirements: null } as { text: string };
}

export function job(n: number, bullets: number): Job {
  return {
    type: "job",
    job_id: `job-company-${n}`,
    company: `Invented Company ${n}`,
    positions: [{ title: "Software Engineer", period: { start: String(2020 - n), end: String(2021 - n) } }],
    intro: line("Builds the ordering system of a chain of invented bakeries, from the first sketch to the support of its users."),
    bullets: Array.from({ length: bullets }, (_, i) =>
      line(
        `Result ${n}.${i + 1}: made the nightly report ${i + 2} times faster by moving the slow part of the work to a queue, measured it for three months and taught two colleagues to look after it, so that the shops see their orders before they open.`,
      ),
    ),
  } as Job;
}

export function cvWithJobs(jobs: number, bullets: number): TailoredCv {
  return { ...exampleCv(), experience: Array.from({ length: jobs }, (_, i) => job(i, bullets)) };
}
