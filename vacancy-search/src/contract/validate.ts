// Validators of the contracts. Each checks the schema first and, only when it passes, what a schema cannot say.
// Each throws ContractError listing every violation of the failed step.
import type { SchemaObject } from "ajv";
import assessmentSchema from "../../contract/assessment.schema.json" with { type: "json" };
import candidateSchema from "../../contract/candidate.schema.json" with { type: "json" };
import filtersSchema from "../../contract/filters.schema.json" with { type: "json" };
import foundVacancySchema from "../../contract/found-vacancy.schema.json" with { type: "json" };
import groupSearchSchema from "../../contract/group-search.schema.json" with { type: "json" };
import proposalSchema from "../../contract/proposal.schema.json" with { type: "json" };
import runSchema from "../../contract/run.schema.json" with { type: "json" };
import { ContractError } from "./error.ts";
import { compileSchema } from "./schema.ts";
import { siteOf } from "./site.ts";
import type { Assessment, CandidateSummary, FilterName, FilterProposal, FoundMark, FoundVacancy, GroupSearch, Range, SearchFilters, SearchRun } from "./types.ts";

/** The JSON Schemas, as stored in `contract/`. */
export const SEARCH_SCHEMAS = {
  filters: filtersSchema,
  foundVacancy: foundVacancySchema,
  run: runSchema,
  groupSearch: groupSearchSchema,
  candidate: candidateSchema,
  assessment: assessmentSchema,
  proposal: proposalSchema,
};

function validator<T>(name: string, schema: SchemaObject, referenced: SchemaObject[], rules: (value: T) => string[]): (value: unknown) => T {
  const check = compileSchema(schema, referenced);
  return (value) => {
    const broken = check(value);
    const violations = broken.length > 0 ? broken : rules(value as T);
    if (violations.length > 0) throw new ContractError(name, violations);
    return value as T;
  };
}

/** Violations for values that occur twice. `at` gives the path of the i-th value. */
function duplicates(values: string[], at: (index: number) => string): string[] {
  return values.flatMap((value, i) => (values.indexOf(value) < i ? [`${at(i)}: duplicate "${value}"`] : []));
}

function checkRange(range: Range | null, at: string): string[] {
  if (!range) return [];
  const { min, max } = range;
  if (min === null && max === null) return [`${at}: has no minimum and no maximum, use null instead of the range`];
  if (min !== null && max !== null && min > max) return [`${at}: the minimum ${min} is above the maximum ${max}`];
  return [];
}

function isBefore(time: string, other: string): boolean {
  return Date.parse(time) < Date.parse(other);
}

function checkFilters(filters: Pick<SearchFilters, "company_size" | "years_of_experience">, at = ""): string[] {
  return [
    ...checkRange(filters.company_size, `${at}/company_size`),
    ...checkRange(filters.years_of_experience, `${at}/years_of_experience`),
  ];
}

/** Checks search filters. */
export const validateFilters = validator<SearchFilters>("Search filters", filtersSchema, [], (filters) => checkFilters(filters));

/** Checks a found vacancy. */
export const validateFoundVacancy = validator<FoundVacancy>("Found vacancy", foundVacancySchema, [], (vacancy) => {
  const violations = [
    ...checkRange(vacancy.company.size, "/company/size"),
    ...checkRange(vacancy.years_of_experience, "/years_of_experience"),
    ...checkRange(vacancy.salary, "/salary"),
    ...duplicates(
      vacancy.postings.map(({ source, source_id }) => `${source}: ${source_id}`),
      (i) => `/postings/${i}`,
    ),
  ];
  vacancy.postings.forEach(({ url }, i) => {
    if (siteOf(url) === null) violations.push(`/postings/${i}/url: is not the address of a site: "${url}"`);
  });
  const { source, source_id } = vacancy.description_posting;
  if (!vacancy.postings.some((posting) => posting.source === source && posting.source_id === source_id)) {
    violations.push(`/description_posting: the vacancy has no posting "${source}: ${source_id}"`);
  }
  if (isBefore(vacancy.last_seen_at, vacancy.first_seen_at)) violations.push("/last_seen_at: is before first_seen_at");
  return violations;
});

/** Every set filter is in one list of `filter_use`, and a filter that is not set is in none. */
function checkFilterUse({ filters, filter_use }: SearchRun): string[] {
  const violations: string[] = [];
  const seen = new Set<FilterName>();
  for (const list of ["by_source", "by_code", "not_applied"] as const) {
    filter_use[list]?.forEach((name, i) => {
      const at = `/filter_use/${list}/${i}`;
      if (filters[name] === null) violations.push(`${at}: the filter "${name}" is not set`);
      else if (seen.has(name)) violations.push(`${at}: the filter "${name}" is already in another list`);
      seen.add(name);
    });
  }
  for (const [name, value] of Object.entries(filters)) {
    if (name !== "schema_version" && value !== null && !seen.has(name as FilterName)) {
      violations.push(`/filter_use: does not say where the filter "${name}" is applied`);
    }
  }
  return violations;
}

type StateField = "source_run_id" | "started_at" | "finished_at" | "counts" | "cost_usd" | "error";

/** Whether a field has a value in a state; a field that is not listed may have one. */
const STATE_FIELDS: Record<SearchRun["state"], Partial<Record<StateField, "set" | "null">>> = {
  queued: { source_run_id: "null", started_at: "null", finished_at: "null", counts: "null", cost_usd: "null", error: "null" },
  running: { started_at: "set", finished_at: "null", error: "null" },
  succeeded: { started_at: "set", finished_at: "set", counts: "set", cost_usd: "set", error: "null" },
  failed: { finished_at: "set", error: "set" },
};

function checkState(run: SearchRun): string[] {
  const violations: string[] = [];
  for (const [field, expected] of Object.entries(STATE_FIELDS[run.state]) as [StateField, "set" | "null"][]) {
    if ((run[field] === null) === (expected === "null")) continue;
    violations.push(`/${field}: must ${expected === "null" ? "be null" : "not be null"} when the state is "${run.state}"`);
  }
  // A run can fail before it starts; then there is no run at the source and nothing was received or paid.
  if (run.state === "failed" && run.started_at === null) {
    for (const field of ["source_run_id", "counts", "cost_usd"] as const) {
      if (run[field] !== null) violations.push(`/${field}: must be null when the run did not start`);
    }
  }
  if (run.started_at && isBefore(run.started_at, run.created_at)) violations.push("/started_at: is before created_at");
  if (run.finished_at && isBefore(run.finished_at, run.started_at ?? run.created_at)) {
    violations.push(`/finished_at: is before ${run.started_at ? "started_at" : "created_at"}`);
  }
  return violations;
}

/** Checks a search run. */
export const validateRun = validator<SearchRun>("Search run", runSchema, [filtersSchema], (run) => {
  const violations = [...checkFilters(run.filters, "/filters"), ...checkFilterUse(run), ...checkState(run)];
  if (run.counts) {
    const { received, new: fresh, known, added, dropped, over_limit, skipped } = run.counts;
    const sum = fresh + known + dropped + over_limit + skipped;
    // Several postings can be one vacancy, so the sum may be less than what was received.
    if (sum > received) {
      violations.push(`/counts: new, known, dropped, over_limit and skipped give ${sum}, more than the ${received} received`);
    }
    if (added > fresh + known) violations.push(`/counts/added: is ${added}, more than the ${fresh + known} new and known vacancies`);
  }
  return violations;
});

function checkMark({ mark, vacancy_id }: FoundMark, at = ""): string[] {
  if (mark === "taken" && vacancy_id === null) return [`${at}/vacancy_id: must not be null when the mark is "taken"`];
  if (mark !== "taken" && vacancy_id !== null) return [`${at}/vacancy_id: must be null when the mark is "${mark}"`];
  return [];
}

/** Checks the mark of one found vacancy, one item of `found` in a group search. */
export const validateFoundMark = validator<FoundMark>(
  "Mark of a found vacancy",
  { $ref: `${groupSearchSchema.$id}#/definitions/found_mark` },
  [filtersSchema, groupSearchSchema],
  (mark) => checkMark(mark),
);

/** Checks the search of a group: its sources and marks. */
export const validateGroupSearch = validator<GroupSearch>("Group search", groupSearchSchema, [filtersSchema], (search) => {
  const sources = search.sources ?? [];
  const found = search.found ?? [];
  return [
    ...duplicates(sources.map(({ id }) => id), (i) => `/sources/${i}/id`),
    ...sources.flatMap(({ kind, filters, example_vacancy_ids }, i) => {
      const at = `/sources/${i}`;
      const violations = checkFilters(filters, `${at}/filters`);
      if ((kind === "examples") !== (example_vacancy_ids !== null)) {
        violations.push(`${at}/example_vacancy_ids: must ${kind === "examples" ? "not be null" : "be null"} when the kind is "${kind}"`);
      }
      return violations;
    }),
    ...duplicates(found.map(({ found_vacancy_id }) => found_vacancy_id), (i) => `/found/${i}/found_vacancy_id`),
    ...found.flatMap((mark, i) => checkMark(mark, `/found/${i}`)),
  ];
});

/** Checks the summary of the candidate, which another module makes. */
export const validateCandidate = validator<CandidateSummary>("Candidate summary", candidateSchema, [], ({ skills, languages }) => [
  ...duplicates((skills ?? []).map(({ name }) => name), (i) => `/skills/${i}/name`),
  ...duplicates((languages ?? []).map(({ name }) => name), (i) => `/languages/${i}/name`),
]);

/** Checks the assessment of a found vacancy. Whether its quotes and references are right only its step can say. */
export const validateAssessment = validator<Assessment>("Assessment", assessmentSchema, [], ({ restrictions }) =>
  (restrictions ?? []).flatMap(({ stops, profile_refs }, i) =>
    (stops === "unknown") === (profile_refs === null) ? [] : [`/restrictions/${i}/profile_refs: must ${stops === "unknown" ? "be null" : "name what in the profile says so"} when stops is "${stops}"`],
  ),
);

/** Checks a proposal of filters. Whether its values come from the examples only its step can say. */
export const validateProposal = validator<FilterProposal>("Filter proposal", proposalSchema, [filtersSchema], ({ filters, reasons, examples, titles_not_met, read }) => {
  const ids = examples.map(({ vacancy_id }) => vacancy_id);
  const others = (list: { vacancy_id: string }[] | null, at: string): string[] =>
    (list ?? []).flatMap(({ vacancy_id }, i) => (ids.includes(vacancy_id) ? [] : [`/${at}/${i}/vacancy_id: "${vacancy_id}" is not one of the examples`]));
  return [
    ...checkFilters(filters, "/filters"),
    ...Object.entries(reasons).flatMap(([name, reason]) =>
      (reason === null) === (filters[name as keyof typeof filters] === null) ? [] : [`/reasons/${name}: must ${reason === null ? "say why the filter is set" : "be null when the filter is"}`],
    ),
    ...duplicates(ids, (i) => `/examples/${i}/vacancy_id`),
    ...others(titles_not_met, "titles_not_met"),
    ...others(read, "read"),
  ];
});
