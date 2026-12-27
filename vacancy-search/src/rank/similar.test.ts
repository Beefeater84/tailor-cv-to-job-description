// How similar found vacancies are to example vacancies.
// Cases:
// - the bands: the same work, a related one, another one, another profession; the facts that explain them;
// - rare skills weigh more than those of every vacancy, and general ones hardly count;
// - the closest example counts, and it is named; examples of another kind are known;
// - too little text is unknown, in the vacancy and in the examples; a short example does not hide a good one;
// - a short text and a long one; tags that no other text has;
// - an example is not similar to itself: taken, under another address, with a part of the text; another opening of the company is;
// - openings that only a template makes alike: kept apart by the intake, another team in the title, shared paragraphs;
// - titles and levels in their usual writings; titles that are too broad;
// - the examples change neither the fit nor the market map; without examples nothing is compared;
// - the order: the band, then the final order, what is ruled out last in its band; without a profile the score;
// - a thousand found vacancies against five examples.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CandidateSummary, FoundVacancy } from "../contract/index.ts";
import type { MarkedVacancy } from "../storage/index.ts";
import { example as contractExample, foundVacancy } from "../storage/testing.ts";
import { inSimilarOrder, isBroadTitle, rankVacancies } from "./index.ts";
import type { ExampleVacancy, QuickFit, RankedGroupVacancy, Similarity, SimilarityBand } from "./index.ts";
import { comparedTitle, titleLikeness } from "./profession.ts";
import { SKILL_ENTRIES } from "./vocabulary.ts";

const AI = "You build RAG pipelines with Python, LangChain and PostgreSQL on AWS. You know LLM evaluation, Docker and Kubernetes.";
const WEB = "You build screens with React, TypeScript, Next.js and GraphQL. You test with Playwright and write CSS.";

const example = (id: string, change: Partial<ExampleVacancy> = {}): ExampleVacancy => ({ id, title: "Senior AI Engineer", company: `Example ${id}`, description: AI, skills: null, work_format: null, seniority: null, ...change });
const marked = (vacancy: FoundVacancy, vacancyId: string | null = null): MarkedVacancy => ({ mark: vacancyId === null ? { found_vacancy_id: vacancy.id, mark: "new", vacancy_id: null } : { found_vacancy_id: vacancy.id, mark: "taken", vacancy_id: vacancyId }, vacancy });
const found = (company: string, change: Partial<FoundVacancy> = {}): FoundVacancy => foundVacancy(company, { title: "AI Engineer", description: AI, ...change });

/** What every list has besides: nobody asks for the same skills. */
const OTHERS = [found("Other 1", { title: "Data Engineer", description: "Spark, Airflow, Python and Snowflake." }), found("Other 2", { title: "Java Developer", description: "Java, Spring Boot, Kafka and Oracle." }), found("Other 3", { title: "Frontend Engineer", description: WEB })];

function resultOf(vacancy: FoundVacancy, ...examples: ExampleVacancy[]): { similarity: Similarity | null; same_as: string | null } {
  return rankVacancies([vacancy, ...OTHERS].map((each) => marked(each)), null, examples).vacancies[0]!;
}
const similarityOf = (change: Partial<FoundVacancy>, ...examples: ExampleVacancy[]): Similarity => resultOf(found("Acorn", change), ...(examples.length > 0 ? examples : [example("a")])).similarity!;

test("the bands and what explains them", () => {
  const same = similarityOf({ description: "Our agents run on AWS with Python and LangChain. We use RAG over PostgreSQL and care about LLM evaluation.", work_format: "remote" }, example("a", { work_format: "remote" }));
  assert.deepEqual([same.band, same.example, same.title, same.seniority, same.work_format], ["very_similar", "a", "same", "unknown", "same"]);
  for (const name of ["Python", "LangChain", "RAG"]) assert.ok(same.shared_skills!.includes(name), name);

  const related = similarityOf({ title: "Backend Engineer", description: "Python, PostgreSQL, Docker, Django, Redis, RabbitMQ and AWS." });
  assert.deepEqual([related.band, related.title], ["similar", "same_field"]);
  const other = similarityOf({ title: "Frontend Engineer", description: WEB });
  assert.deepEqual([other.band, other.shared_skills], ["little", null]);
  const recruiter = similarityOf({ title: "Technical Recruiter", description: AI });
  assert.deepEqual([recruiter.band, recruiter.title], ["little", "other"], "the same words, another job");
  assert.ok(related.score < same.score && other.score < related.score);
});

test("a rare skill says more than one of every vacancy", () => {
  const list = [
    found("Rare", { title: "Engineer", description: "LangChain, Terraform, Redis and Java." }),
    found("Usual", { title: "Engineer", description: "Python, Terraform, Redis and Java." }),
    ...Array.from({ length: 20 }, (_, i) => found(`Python ${i}`, { title: "Engineer", description: "Python, Go, Kafka and Scala." })),
  ];
  const { vacancies } = rankVacancies(list.map((each) => marked(each)), null, [example("a", { description: "LangChain, Python, Kubernetes and PostgreSQL." })]);
  assert.ok(vacancies[0]!.similarity!.score > vacancies[1]!.similarity!.score);
  const general = similarityOf({ title: "Engineer", description: "Git, Agile, Java, Spring Boot and Oracle." }, example("a", { description: "Git, Agile, Python, LangChain and RAG." }));
  assert.equal(general.band, "little");
});

test("the closest example counts", () => {
  const examples = [example("ai"), example("web", { title: "Frontend Engineer", description: WEB }), example("ai-2", { company: "Birch" })];
  const web = similarityOf({ title: "Frontend Developer", description: "React, TypeScript, Next.js, GraphQL and Playwright." }, ...examples);
  assert.deepEqual([web.example, web.band], ["web", "very_similar"]);
  assert.equal(similarityOf({}, ...examples).example, "ai");
  const { examples: compared } = rankVacancies([], null, examples);
  assert.deepEqual(compared.map(({ id, is_comparable, closest }) => [id, is_comparable, closest]), [["ai", true, { example: "ai-2", band: "very_similar" }], ["web", true, { example: "ai", band: "little" }], ["ai-2", true, { example: "ai", band: "very_similar" }]]);
  assert.equal(rankVacancies([], null, [example("a")]).examples[0]!.closest, null);
});

test("too little text is unknown and not little", () => {
  assert.equal(similarityOf({ description: "Join us and build with Python." }).band, "unknown");
  const short = example("short", { description: "Join us." });
  assert.equal(similarityOf({}, short).band, "unknown");
  assert.deepEqual([similarityOf({}, short, example("a")).band, similarityOf({ title: "Frontend Engineer", description: WEB }, short, example("a")).band], ["very_similar", "little"]);
  assert.equal(similarityOf({ title: "Accountant", description: "You keep the books." }).band, "little", "the title is enough");
});

test("a short text and a long one with tags can be similar", () => {
  const long = `${AI} Also Terraform, Redis, Kafka, Go, React, TypeScript, Java and Snowflake. ${"We care about people and harbours. ".repeat(100)}`;
  assert.equal(similarityOf({ description: "Python, LangChain, RAG and AWS." }, example("a", { description: long })).band, "similar");
  const tags = ["Harbour Planning", "Tide Tables", "Crane Control", "Dock Scheduling", "Buoy Mapping"];
  const [without, withTags] = [similarityOf({}), similarityOf({ skills: tags })];
  assert.equal(withTags.score, without.score, "names that only one source uses say nothing");
});

test("an example is not similar to itself", () => {
  const own = example("a", { title: "AI Engineer, Search", company: "Acorn GmbH", description: `${AI} ${"We plan harbours with small teams and clear goals every single day of the year. ".repeat(6)}` });
  const again = found("Acorn", { title: "AI Engineer, Search | Germany | Remote", description: own.description });
  assert.deepEqual(resultOf(again, own), { ...resultOf(again, own), similarity: null, same_as: "a" });
  const page = { ...own, description: `${own.description} ${"Our benefits are many, from a bicycle to a boat on the lake near the office. ".repeat(20)}` };
  assert.equal(resultOf(again, page).same_as, "a", "the page has more text than the source");
  assert.equal(resultOf({ ...again, company: { ...again.company, name: "Acorn Harbours" } }, own).same_as, "a", "the same text under another name");
  assert.equal(resultOf({ ...again, title: "AI Engineer, Search (m/w/d)", company: { ...again.company, name: "Birch" } }, own).same_as, "a", "published by an agency");
  const taken = rankVacancies([marked(found("Birch", { description: WEB }), "a")], null, [own]).vacancies[0]!;
  assert.deepEqual([taken.similarity, taken.same_as], [null, "a"], "the mark says it, whatever the texts are");
  assert.equal(resultOf(found("Acorn", { title: "Senior AI Engineer, Search", description: own.description }), { ...own, title: "Staff AI Engineer, Search" }).same_as, null, "another level is another opening");
  assert.equal(resultOf(found("Acorn", { title: "AI Engineer, Search" }), { ...own, description: WEB }).same_as, null, "another text");
  const generic = found("Acorn", { title: "Engineer", description: own.description });
  assert.equal(resultOf(generic, { ...own, title: "Engineer" }).same_as, "a");
});

/** Text about one team: every word with a number of its own is in no other text. */
const about = (team: string, words: number): string => Array.from({ length: words }, (_, i) => `${team}${i}`).join(" ");
const TEMPLATE = `${AI}\n\n${about("template", 200)}`;

test("two openings that a template makes alike are two vacancies", () => {
  const sameAs = (list: MarkedVacancy[], ...examples: ExampleVacancy[]): (string | null)[] => rankVacancies(list, null, examples).vacancies.map(({ same_as }) => same_as);
  const opening = (id: string, title: string, team: string, own = 60): FoundVacancy => found("Acorn", { id, title, description: `${TEMPLATE}\n\n${about(team, own)}` });
  const [payments, search] = [opening("p", "Backend Engineer", "payments"), opening("s", "Backend Engineer", "search")];
  const example1 = example("a", { title: "Backend Engineer", company: "Acorn", description: payments.description });
  assert.deepEqual(sameAs([marked(payments, "a"), marked(search)], example1), ["a", null], "the example has its own record");
  assert.deepEqual(sameAs([marked({ ...payments }, "a"), marked({ ...payments, id: "p2" })], example1), ["a", null], "the intake kept them apart, whatever the texts are");
  assert.deepEqual(sameAs([marked(search), marked(payments)], example1), [null, "a"], "without a record of its own the texts tell");
  assert.deepEqual(sameAs([marked(search)], example1), [null], "when in doubt it is another one");

  const teams = [opening("p", "Backend Engineer, Payments", "payments", 5), opening("s", "Backend Engineer, Search", "search", 5), opening("b", "Backend Engineer", "base", 5)];
  assert.deepEqual(sameAs(teams.map((each) => marked(each)), { ...example1, title: "Backend Engineer, Payments", description: teams[0]!.description }), ["a", null, null], "another team");

  // The source gives only what the company writes everywhere.
  const cut = [found("Acorn", { id: "s", title: "Backend Engineer", description: TEMPLATE }), opening("d", "Designer", "design")];
  assert.deepEqual(sameAs(cut.map((each) => marked(each)), example1), [null, null]);
});

test("titles and levels are read in their usual writings", () => {
  const likeness = (a: string, b: string): string => titleLikeness(comparedTitle(a), comparedTitle(b));
  for (const [a, b] of [["AI Engineer, Search | Berlin", "Senior AI Engineer (m/f/d)"], ["Software Engineer, AI", "AI Engineer"], ["Front-End Developer", "Frontend Engineer"], ["Senior Accountant", "Accountant"]] as const) {
    assert.deepEqual([likeness(a, b), likeness(b, a)], ["same", "same"], `${a} / ${b}`);
  }
  assert.equal(likeness("Engineer", "AI Engineer"), "same_field", "one word is not enough");
  assert.equal(likeness("AI Engineer", "Technical Recruiter"), "other");
  const level = (title: string, seniority: string | null, own: string): string => similarityOf({ title, seniority }, example("a", { title: own })).seniority;
  assert.deepEqual([level("Sr. AI Engineer", null, "Senior AI Engineer"), level("Lead AI Engineer", null, "Senior AI Engineer"), level("AI Engineer Intern", null, "Senior AI Engineer")], ["same", "near", "different"]);
  assert.deepEqual([level("AI Engineer", "Mid-Senior level", "Senior AI Engineer"), level("AI Engineer", "Entry level", "Senior AI Engineer"), level("AI Engineer", "Whatever", "Senior AI Engineer")], ["same", "different", "unknown"]);
  for (const title of ["Engineer", "Senior Developer", "Manager", "Entwickler", "Lead", "AI", "", "Staff Engineer (m/w/d)", "Engineer m/f/x", "Consultant (all genders)", "Engineer | Remote"]) assert.ok(isBroadTitle(title), title);
  for (const title of ["AI Engineer", "Recruiter", "Softwareentwickler", "Team Lead", "Engineering Manager", "DevOps"]) assert.ok(!isBroadTitle(title), title);
});

const CANDIDATE: CandidateSummary = {
  schema_version: "1.0", target_roles: ["AI Engineer"], skills: [{ name: "Python", state: "backed" }, { name: "RAG", state: "backed" }], languages: null,
  places: { apply: null, current: null, relocation: null }, work_formats: ["remote"], years_of_experience: null,
};

test("examples change neither the fit nor the market map", () => {
  const list = [found("Acorn", { skills: ["Tide Tables"] }), ...OTHERS].map((each) => marked(each));
  const [without, withExamples] = [rankVacancies(list, CANDIDATE), rankVacancies(list, CANDIDATE, [example("a", { skills: ["Crane Control", "Python"], description: `${AI} Crane Control.` })])];
  assert.deepEqual(withExamples.market, without.market);
  assert.deepEqual(withExamples.vacancies.map(({ found_vacancy_id, fit }) => [found_vacancy_id, fit]), without.vacancies.map(({ found_vacancy_id, fit }) => [found_vacancy_id, fit]));
  assert.ok(without.vacancies.every(({ similarity, same_as }) => similarity === null && same_as === null));
});

test("the order: the band, then the fit, and what is ruled out last in its band", () => {
  const ranked = (id: string, band: SimilarityBand | null, fit: QuickFit["band"] | null, change: { country?: "no"; read?: "good" | "poor"; score?: number; outdated?: boolean } = {}): RankedGroupVacancy => ({
    found_vacancy_id: id,
    mark: "new",
    similarity: band && ({ band, score: change.score ?? 0.5 } as Similarity),
    same_as: band ? null : "a",
    fit: fit && ({ band: fit, score: 0.5, country: { suits: change.country ?? "unknown" }, language: { suits: "yes" }, work_format: { suits: "unknown" } } as QuickFit),
    assessment: change.read ? { ...contractExample("assessment"), fit: change.read } : null,
    outdated: change.outdated ? { vacancy: true, candidate: false } : null,
  });
  const order = (...vacancies: RankedGroupVacancy[]): string[] => inSimilarOrder(vacancies).map(({ found_vacancy_id }) => found_vacancy_id);
  assert.deepEqual(
    order(
      ranked("itself", null, "good"),
      ranked("little", "little", "good"),
      ranked("unknown", "unknown", "good"),
      ranked("similar", "similar", "good"),
      ranked("very-abroad", "very_similar", "possible", { country: "no" }),
      ranked("very-read-poor", "very_similar", "good", { read: "poor" }),
      ranked("very-poor", "very_similar", "poor"),
      ranked("very-good", "very_similar", "good"),
      ranked("very-read-good", "very_similar", "possible", { country: "no", read: "good" }),
    ),
    ["very-read-good", "very-good", "very-poor", "very-abroad", "very-read-poor", "similar", "unknown", "little", "itself"],
  );
  assert.deepEqual(order(ranked("b", "similar", null, { score: 0.4 }), ranked("a", "similar", null, { score: 0.6 })), ["a", "b"]);
});

test("a thousand found vacancies are compared with five examples in little more time than they are ranked", (t) => {
  const names = SKILL_ENTRIES.map(({ name }) => name);
  const textOf = (n: number): string => Array.from({ length: 90 }, (_, i) => `We plan the work with small teams and use ${names[(n * 31 + i * 17 * (i % 3)) % names.length]!}, every day of the week.`).join(" ");
  // All of one company and one title, so that every text has to be compared word by word.
  const list = Array.from({ length: 1000 }, (_, i) => marked(foundVacancy("Acorn", { id: `acorn-${i}`, title: "AI Engineer", description: textOf(i) })));
  const examples = Array.from({ length: 5 }, (_, i) => example(`e${i}`, { title: "AI Engineer", company: "Acorn", description: textOf(i * 211 + 5000) }));
  const timeOf = (run: () => unknown): number => {
    const start = process.threadCpuUsage();
    run();
    const { user, system } = process.threadCpuUsage(start);
    return (user + system) / 1000;
  };
  timeOf(() => rankVacancies(list.slice(0, 100), CANDIDATE, examples));
  const [ranked, compared] = [timeOf(() => rankVacancies(list, CANDIDATE)), timeOf(() => rankVacancies(list, CANDIDATE, examples))];
  t.diagnostic(`${Math.round(ranked)} ms without examples, ${Math.round(compared)} ms with 5`);
  assert.ok(compared < ranked * 6 + 1000, `${Math.round(ranked)} ms, ${Math.round(compared)} ms`);
});
