// Helpers for tests of other modules: sources that ask nobody, postings and found vacancies of invented companies, and the command line with them.
export { BILLING, MAPS, collected } from "../collect/testing.ts";
export { fakeSource, freeSource, paidSource } from "../run/testing.ts";
export type { FakeSource } from "../run/testing.ts";
export { foundVacancy, posting } from "../storage/testing.ts";
export { main } from "../commands/index.ts";
