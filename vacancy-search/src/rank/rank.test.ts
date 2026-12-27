// The ranking of found vacancies and the market map.
// Cases:
// - the vocabulary: every name belongs to one skill, and the marks are of its own names;
// - implied skills: every name exists, nothing goes in a circle, only from narrow to broad, with the skill they follow from;
// - tags that say nothing are no skills, and one skill in singular and plural is one;
// - names that are ordinary words count where a skill is meant, and nowhere else; the longest name wins;
// - a skill that is not asked for, an address and the name of the company itself are no skills;
// - tags and skills of the profile: known names, several in one, new ones that join; generic tags do not;
// - each vacancy counts once per skill; hidden ones do not count; the state in the profile;
// - the fit: bands, facts, missing data, a long list of tags, few skills, a title of another profession or without its skill;
// - countries from free texts, languages, work formats and years;
// - the strength of a mention, choices, sentences about the company; must-haves and years that lower the fit;
// - hostile texts take a short time, and a vacancy that cannot be read is unknown alone;
// - the fit of a vacancy does not depend on the others, also when their tags hold known names; the order;
// - a summary of another shape is refused;
// - an assessment is outdated when the text or the candidate changes, and not when only dates and addresses do;
// - the ranking of a group with its assessments; the time grows with the number of vacancies, and not faster.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ContractError } from "../contract/index.ts";
import type { Assessment, CandidateSummary, FoundVacancy } from "../contract/index.ts";
import { rootWithGroup } from "../run/testing.ts";
import { saveAssessments, saveFoundToGroup, setMark } from "../storage/index.ts";
import type { MarkedVacancy } from "../storage/index.ts";
import { foundVacancy, posting } from "../storage/testing.ts";
import { candidateHash, changesSince, rankGroup, rankVacancies, vacancyHash } from "./index.ts";
import type { QuickFit } from "./index.ts";
import { titleMatcherFor } from "./profession.ts";
import { SKILL_ENTRIES, tokensOf } from "./vocabulary.ts";

const marked = (vacancy: FoundVacancy, mark: "new" | "hidden" = "new"): MarkedVacancy => ({ mark: { found_vacancy_id: vacancy.id, mark, vacancy_id: null }, vacancy });

/** The skills of one vacancy, by name. */
function skillsOf(description: string, change: Partial<FoundVacancy> = {}): string[] {
  const { market } = rankVacancies([marked(foundVacancy("Acorn", { description, ...change }))], null);
  return (market.skills ?? []).map(({ name }) => name).sort();
}

const CANDIDATE: CandidateSummary = {
  schema_version: "1.0",
  target_roles: ["AI Engineer"],
  skills: ["Python", "TypeScript", "LLM", "RAG", "PostgreSQL"].map((name) => ({ name, state: "backed" })),
  languages: [{ name: "English", level: "C1" }, { name: "German", level: "A2" }],
  places: { apply: ["Spain", "Germany"], current: "Lisbon, Portugal", relocation: null },
  work_formats: ["remote", "hybrid"],
  years_of_experience: 6,
};
const NOW = { summary: CANDIDATE, sha256: candidateHash(CANDIDATE) };
const STACK = "You know Python, LLM, RAG and PostgreSQL.";

function fitOf(vacancy: Partial<FoundVacancy>, candidate: Partial<CandidateSummary> = {}): QuickFit {
  return rankVacancies([marked(foundVacancy("Acorn", { title: "AI Engineer", description: STACK, ...vacancy }))], { ...CANDIDATE, ...candidate }).vacancies[0]!.fit!;
}
const at = (text: string, country: string | null = null): Partial<FoundVacancy> => ({ postings: [posting("1", { locations: [{ text, city: null, country }] })] });

test("every name of the vocabulary belongs to one skill", () => {
  assert.ok(SKILL_ENTRIES.length >= 200);
  const owners = new Map<string, string>();
  for (const { name, other_names = [], exact = [], ordinary = [], tag_only = [] } of SKILL_ENTRIES) {
    const names = [name, ...other_names];
    for (const each of names) {
      const key = tokensOf(each).map(({ key }) => key).join(" ");
      assert.ok(key, name);
      assert.ok([undefined, name].includes(owners.get(key)), `"${each}" is of ${owners.get(key)} and of ${name}`);
      owners.set(key, name);
    }
    for (const each of [...exact, ...ordinary, ...tag_only]) assert.ok(names.includes(each), `${name}: "${each}" is marked and not a name`);
  }
});

test("implied skills exist, go in no circle and only from narrow to broad", () => {
  const entries = new Map(SKILL_ENTRIES.map((entry) => [entry.name, entry]));
  assert.equal(entries.size, SKILL_ENTRIES.length);
  const reachable = (name: string, path: string[] = []): Set<string> => {
    assert.ok(!path.includes(name), `a circle: ${[...path, name].join(" -> ")}`);
    const entry = entries.get(name);
    assert.ok(entry, `"${name}" of "${path.at(-1)}" is not in the vocabulary`);
    return new Set((entry.implies ?? []).flatMap((broader) => [broader, ...reachable(broader, [...path, name])]));
  };
  for (const { name, implied_by_all = [] } of SKILL_ENTRIES) {
    reachable(name);
    for (const each of implied_by_all) assert.ok(entries.has(each), `"${each}" of "${name}"`);
  }
  for (const [from, never] of [["AWS", "Azure"], ["AWS", "Google Cloud"], ["React", "Vue.js"], ["LLM", "Machine learning"], ["LLM", "LLM fine-tuning"], ["Model evaluation", "LLM"], ["Model fine-tuning", "LLM"], ["AngularJS", "TypeScript"], ["TypeScript", "Python"], ["SQL", "PostgreSQL"]] as const) {
    assert.ok(!reachable(from).has(never), `${from} -> ${never}`);
  }
});

test("a broader skill follows from a narrower one of the profile", () => {
  const profile = (...names: string[]): Partial<CandidateSummary> => ({ skills: names.map((name) => ({ name, state: name.startsWith("Mongo") ? "named" : "backed" })) });
  const text = "- SQL\n- NoSQL\n- Frontend development\n- Backend development\n- Full-stack development\n- MySQL";
  const fit = fitOf({ title: "Engineer", description: text }, profile("PostgreSQL", "MongoDB", "Next.js", "NestJS"));
  const states = [...fit.covered!, ...fit.missing!].map(({ name, state, through }) => [name, state, through]);
  assert.deepEqual(states, [
    ["SQL", "implied", ["PostgreSQL"]],
    ["NoSQL", "implied", ["MongoDB"]],
    ["Frontend development", "implied", ["Next.js"]],
    ["Backend development", "implied", ["NestJS"]],
    ["Full-stack development", "implied", ["Next.js", "NestJS"]],
    ["MySQL", "not_in_profile", null],
  ]);
  assert.equal(fit.skill_share, 0.55, "less than backed, and still less when the narrower skill is only named");
  assert.deepEqual(fitOf({ title: "Engineer", description: text }, profile("Next.js")).covered?.map(({ name }) => name), ["Frontend development"]);

  const named = rankVacancies([marked(foundVacancy("Acorn", { description: "- SQL" }))], { ...CANDIDATE, skills: [{ name: "SQL", state: "named" }, { name: "PostgreSQL", state: "backed" }] });
  assert.deepEqual(named.market.skills?.[0], { name: "SQL", vacancies: 1, state: "named", through: null, is_general: false }, "what the profile itself says stays");
});

test("tags that say nothing are no skills, and singular and plural are one", () => {
  const nothing = ["Production Services", "Production Systems", "Production Software", "Production Engineering", "Tool Integration", "Technical Design", "Technical Specifications", "Software Design",
    "Solution Architecture", "Model Infrastructure", "Memory Management", "Swedish Fluency", "Polish and English", "German C2", "Financial Services and Insurance", "Stakeholder Communication", "Problem-Solving"];
  assert.deepEqual(skillsOf("We are a team.", { skills: nothing }), []);
  assert.deepEqual(skillsOf("We are a team.", { skills: ["Structured Output", "Structured Outputs", "Tool Use", "Tool Calling", "Agent Frameworks", "Agent Workflows", "Tide Table", "Tide Tables"] }), [
    "AI agents", "Structured outputs", "Tide Table", "Tool calling",
  ]);
});

test("a name that is an ordinary word counts only where a skill is meant", () => {
  const cases: [string, string[]][] = [
    ["We write services in Go and Python.", ["Go", "Python"]],
    ["Go, Rust, or C++", ["C++", "Go", "Rust"]],
    ["- Go\n- Kubernetes", ["Go", "Kubernetes"]],
    ["- 3+ years of experience with **Go**", ["Go"]],
    ["You will go live with us. Go for it! Our Go-To-Market team and go-to-market plans. Ready, set, go.", []],
    ["We use Docker, go to meetups and rest.", ["Docker"]],
    ["python, go, sql", ["Go", "Python", "SQL"]],
    ["Golang developers", ["Go"]],
    ["We build the frontend with React and Next.js.", ["Next.js", "React"]],
    ["- React quickly to incidents\n- React to feedback\n- Excel in a fast team", []],
    ["- Python\n- Excel in a fast team\n- React quickly\n- SQL", ["Python", "SQL"]],
    ["React Native apps", ["React Native"]],
    ["React 18+ & TypeScript 5. Go 1.22. React 5 days a week.", ["Go", "React", "TypeScript"]],
    ["React/Redux, React.js or ReactJS", ["React", "Redux"]],
    ["Next, you talk to the team. The next step is a call.", []],
    ["Experience with Swift or Kotlin", ["Kotlin", "Swift"]],
    ["A swift answer. Swift decisions. SWIFT payments. Taylor Swift.", []],
    ["Java and Spring Boot, Spring Cloud", ["Java", "Spring", "Spring Boot"]],
    ["We start in Spring. Join us in Spring 2027, or for Spring or summer.", []],
    ["Our Series C, C-level people, Vitamin C and plan C. Copyright (C) 2026", []],
    ["C, C++ and C#", ["C", "C#", "C++"]],
    ["C/C++20, F# and .NET 8, ASP.NET Core", [".NET", "ASP.NET Core", "C", "C++", "F#"]],
    ["C\\+\\+ and C\\#", ["C#", "C++"]],
    ["Our R&D in Python, R & D budget", ["Python"]],
    ["Statistics in R or Python", ["Python", "R", "Statistics"]],
    ["Express your ideas. American Express. Node.js with Express", ["Express", "Node.js"]],
    ["Trust and rust. Rust never sleeps. A Rust engineer", ["Rust"]],
    ["J'ai un chat, ai-je raison. The rest of the team.", []],
    ["AI is our work", ["Artificial intelligence"]],
    ["Knowledge of k8s, Postgres, NodeJS and vector stores", ["Kubernetes", "Node.js", "PostgreSQL", "Vector databases"]],
    ["retrieval-augmented\ngeneration, LLMs, evals, multi-agent systems, Model Context Protocol, prompt-engineering, ML Ops", ["AI agents", "LLM", "LLM evaluation", "MCP", "MLOps", "Prompt engineering", "RAG"]],
    ["JavaScript, not only for scripts", ["JavaScript"]],
    ["CI / CD, A/B tests, scikit-learn, Pub/Sub", ["A/B testing", "CI/CD", "Pub/Sub", "scikit-learn"]],
    ["Python für KI, Erfahrung mit Go", ["Go", "Python"]],
    ["Gute Go-Kenntnisse", ["Go"]],
    ["We fine-tune our processes. We visit networking events, for networking events too.", []],
    ["Fine-tuning LLMs. Experience with fine-tuning and Networking", ["LLM fine-tuning", "Model fine-tuning", "Networking"]],
    ["Model evaluation of classifiers. AngularJS.", ["AngularJS", "Model evaluation"]],
  ];
  for (const [text, expected] of cases) assert.deepEqual(skillsOf(text), expected, text);
});

test("a title names its skills between separators", () => {
  const titled = (title: string): string[] => skillsOf("We are a team.", { title });
  assert.deepEqual(titled("Senior Go Engineer"), ["Go"]);
  assert.deepEqual(titled("Software Engineer (Rust)"), ["Rust"]);
  assert.deepEqual(titled("Software Engineer, Go - Payments"), ["Go"]);
  assert.deepEqual(titled("Go-to-Market Engineer"), []);
  assert.deepEqual(titled("Marketing Intern, Spring 2027"), []);
  assert.deepEqual(titled("R&D Engineer"), []);
});

test("what is not asked for is no skill", () => {
  const cases: [string, string[]][] = [
    ["Python, not Java. No PHP or Perl.", ["Python"]],
    ["You need no prior experience with Kubernetes, Docker or Terraform. We use Python.", ["Python"]],
    ["We don't use Java. Python is a must.", ["Python"]],
    ["Java experience is not required.", []],
    ["Java or Kotlin are not required", []],
    ["Java is not required, but a plus.", ["Java"]],
    ["Not only Python but also Java", ["Java", "Python"]],
    ["No PHP. Later we may use PHP for the shop.", ["PHP"]],
    ["Keine Java-Kenntnisse, Python erforderlich", ["Python"]],
    ["Java wird nicht benötigt", []],
    ["Java und Kotlin werden nicht vorausgesetzt, Python schon", ["Python"]],
    ["Write to jobs@python.example, see https://react.dev/learn, [our page](https://github.com/acorn) or acorn.ai", []],
  ];
  for (const [text, expected] of cases) assert.deepEqual(skillsOf(text), expected, text);
  assert.deepEqual(skillsOf("No Java needed.", { skills: ["Java"] }), [], "the text knows better than the tag");

  const own = { company: { ...foundVacancy("Snowflake Inc.").company } };
  assert.deepEqual(skillsOf("At Snowflake we use Python.", own), ["Python"]);
  assert.deepEqual(skillsOf("At Snowflake we use Python.", { ...own, skills: ["Snowflake"] }), ["Python", "Snowflake"]);
});

test("tags and skills of the profile join the vocabulary", () => {
  assert.deepEqual(skillsOf("We are a team.", { skills: ["go", "Node", "Python (FastAPI)", "Communication", "Harbour logistics", "harbour  Logistics", "Agents"] }), [
    "AI agents", "FastAPI", "Go", "Harbour logistics", "Node.js", "Python",
  ]);
  const tagged = foundVacancy("Acorn", { description: "Ships.", skills: ["Harbour logistics", "Weavium", "Payments"] });
  const texts = foundVacancy("Birch", { description: "- Harbour logistics\n- Experience with Weavium\n- Payments on time are what we offer" });
  const { market } = rankVacancies([marked(tagged), marked(texts)], { ...CANDIDATE, skills: [{ name: "Tide tables", state: "named" }, { name: "Weavium", state: "backed" }] });
  assert.deepEqual(market.skills?.map(({ name, vacancies, state }) => [name, vacancies, state]), [
    ["Harbour logistics", 2, "not_in_profile"],
    ["Weavium", 2, "backed"],
    ["Payments", 1, "not_in_profile"],
  ]);
  const fit = fitOf({ description: "Tide tables, Python and Rust" }, { skills: [{ name: "Tide tables", state: "named" }, { name: "Python/SQL", state: "backed" }] });
  assert.deepEqual(fit.covered, [
    { name: "Tide tables", state: "named", named_in: "text", strength: "mentioned", through: null, is_general: false },
    { name: "Python", state: "backed", named_in: "text", strength: "mentioned", through: null, is_general: false },
  ]);
  assert.deepEqual(fit.missing?.map(({ name }) => name), ["Rust", "Artificial intelligence"]);
});

test("the market map counts each vacancy once and leaves out hidden ones", () => {
  const { market } = rankVacancies(
    [
      marked(foundVacancy("Acorn", { title: "Python Engineer", description: "Python, Python and Python3. Git.", skills: ["Python"] })),
      marked(foundVacancy("Birch", { description: "Python and SQL" })),
      marked(foundVacancy("Cedar", { description: "SQL, Java" }), "hidden"),
      marked(foundVacancy("Dune", { description: "We are kind." })),
    ],
    { ...CANDIDATE, skills: [{ name: "Python", state: "named" }, { name: "Python 3", state: "backed" }, { name: "SQL", state: "named" }] },
  );
  assert.deepEqual(market, {
    vacancies: 3,
    without_skills: 1,
    skills: [
      { name: "Python", vacancies: 2, state: "backed", through: null, is_general: false },
      { name: "Git", vacancies: 1, state: "not_in_profile", through: null, is_general: true },
      { name: "SQL", vacancies: 1, state: "named", through: null, is_general: false },
    ],
  });
  assert.deepEqual(rankVacancies([], null).market, { vacancies: 0, without_skills: 0, skills: null });
  assert.equal(rankVacancies([marked(foundVacancy("Acorn"))], { ...CANDIDATE, skills: null }).market.skills?.[0]?.state, null);
});

test("the fit names its facts", () => {
  assert.deepEqual(fitOf({ ...at("Berlin", "DE"), description: `${STACK} Also Rust and Git.`, work_format: "remote", language: "en", years_of_experience: { min: 5, max: null } }), {
    band: "good",
    score: fitOf({ description: `${STACK} Also Rust and Git.` }).score,
    is_uncertain: false,
    skill_share: 0.811,
    covered: [
      ...["Python", "LLM", "RAG", "PostgreSQL"].map((name) => ({ name, state: "backed", through: null, named_in: "text", strength: "mentioned", is_general: false })),
      { name: "Artificial intelligence", state: "implied", through: ["LLM"], named_in: "title", strength: "mentioned", is_general: true },
    ],
    missing: [
      { name: "Rust", state: "not_in_profile", named_in: "text", strength: "mentioned", through: null, is_general: false },
      { name: "Git", state: "not_in_profile", through: null, named_in: "text", strength: "mentioned", is_general: true },
    ],
    title: { match: "wanted", asked: "AI Engineer", profile: ["AI Engineer"] },
    country: { suits: "yes", asked: ["DE"], profile: ["DE", "ES"] },
    work_format: { suits: "yes", asked: "remote", profile: ["remote", "hybrid"] },
    language: { suits: "yes", asked: "en", profile: "C1" },
    years: { suits: "yes", asks_less: false, asked: { min: 5, max: null }, profile: 6 },
    lowered_by: null,
  });
  assert.equal(fitOf({ description: "Python, Java, Kotlin and PHP" }).band, "possible");
  assert.equal(fitOf({ description: "Python, Java, Kotlin, PHP, Scala and Perl" }).band, "poor");
});

/** The strength of one skill in a text, by the fit. */
function strengthOf(name: string, description: string): string | undefined {
  const { covered, missing } = fitOf({ description });
  return [...(covered ?? []), ...(missing ?? [])].find((skill) => skill.name === name)?.strength;
}

test("the text says how strongly it asks for a skill", () => {
  const cases: [string, string, string][] = [
    ["Java", "You have 5+ years of Java.", "must_have"],
    ["Java", "Java: at least 3 years", "must_have"],
    ["Java", "Strong Java skills and a kind heart.", "must_have"],
    ["Java", "Experience with Java is required.", "must_have"],
    ["Java", "Must have:\n- Java\n- Rust", "must_have"],
    ["Java", "Requirements\n- Hands-on experience with Java", "must_have"],
    ["Java", "What you bring\n- Experience with Java", "required"],
    ["Java", "Du bringst mit:\n- Sehr gute Kenntnisse in Java", "must_have"],
    ["Java", "Our stack: Java, Rust, Kotlin", "mentioned"],
    ["Java", "Requirements\n- Strong skills in languages such as Java", "mentioned"],
    ["Java", "Requirements\n- Strong skills in Java or another compiled language", "mentioned"],
    ["Machine learning", "We bring advanced machine learning to farms.", "mentioned"],
    ["Java", "Requirements\n- Rust\n\nNice to have\n- 3 years of Java", "nice_to_have"],
    ["Java", "Requirements\n- Rust\n- Java is a plus", "nice_to_have"],
    ["Java", "Strong Rust skills, ideally also Java.", "nice_to_have"],
    ["Rust", "Strong Rust skills, ideally also Java.", "must_have"],
    ["Java", "Requirements\n- Experience with Java (JUnit preferred)", "required"],
    ["Java", "Requirements\n- Experience with Java, German is a plus", "required"],
    ["Python", "5+ years of experience with Python, Kubernetes is a plus", "must_have"],
    ["Kubernetes", "5+ years of experience with Python, Kubernetes is a plus", "nice_to_have"],
    ["Python", "Strong Python skills (nice to have: Django)", "must_have"],
    ["Django", "Strong Python skills (nice to have: Django)", "nice_to_have"],
    ["Python", "Sehr gute Kenntnisse in Python, Java ist von Vorteil", "must_have"],
    ["Java", "Sehr gute Kenntnisse in Python, Java ist von Vorteil", "nice_to_have"],
    ["Java", "Java is nice to have, 5+ years of Python", "nice_to_have"],
    ["Python", "Java is nice to have, 5+ years of Python", "must_have"],
    ["Java", "Go, Rust or Java is a plus", "nice_to_have"],
    ["Rust", "Go, Rust or Java is a plus", "nice_to_have"],
    ["Java", "5+ years of Java is a plus", "nice_to_have"],
    ["Python", "Must have: Python. Preferred: Kafka, Terraform.", "must_have"],
    ["Apache Kafka", "Must have: Python. Preferred: Kafka, Terraform.", "nice_to_have"],
    ["Terraform", "Must have: Python. Preferred: Kafka, Terraform.", "nice_to_have"],
    ["Terraform", "Must have: Python. Our stack: Kafka, Terraform.", "mentioned"],
    ["Java", "Nice to have\n- Rust\n\nWhat we offer\n- A team that writes Java", "mentioned"],
  ];
  for (const [name, text, strength] of cases) assert.equal(strengthOf(name, text), strength, text);
});

test("one missing must-have keeps the fit at possible, most of them missing lowers it further", () => {
  const known = `${STACK} We use TypeScript.`;
  assert.deepEqual([fitOf({ description: known }).band, fitOf({ description: `${known} Java is used too.` }).band], ["good", "good"]);
  const one = fitOf({ description: `${known}\nYou have 5+ years of Java.` });
  assert.deepEqual([one.band, one.lowered_by, one.missing?.[0]?.name, one.missing?.[0]?.strength], ["possible", ["must_have"], "Java", "must_have"]);
  assert.equal(fitOf({ description: `${known}\nYou have 5+ years of Java.\nStrong Rust skills.` }).band, "poor");
  const some = fitOf({ description: "Strong Python skills. Strong LLM skills. Strong RAG skills. Strong Java skills. Strong Rust skills." });
  assert.deepEqual([some.band, some.lowered_by], ["possible", ["must_have"]]);
  assert.equal(fitOf({ description: `${known}\nJava is a plus.` }).lowered_by, null);
  assert.equal(fitOf({ description: `${known}\nYou must have Git.` }).lowered_by, null);
});

test("one of several skills is enough when the text says so", () => {
  const fit = fitOf({ description: `${STACK}\nStrong skills in Java, Rust or TypeScript.` });
  assert.deepEqual([fit.band, fit.lowered_by, fit.missing?.map(({ strength }) => strength)], ["good", null, ["alternative", "alternative"]]);
  // None of them is known: one skill is missing, not two.
  assert.equal(fitOf({ description: `${STACK}\nStrong skills in Java or Rust.` }).band, "possible");
});

test("the usual ways to offer a choice are known", () => {
  for (const choice of [
    "5+ years of experience with one or more of Python, Java, Go, Kotlin",
    "Strong experience in at least one of: Java, Python, C#",
    "Strong skills in any of Python, Java and Kotlin",
    "Strong skills in either Java or Python",
    "5+ years of Java/Kotlin/Python",
    "5+ years with at least one modern language (Java, Python, Kotlin)",
    "Sehr gute Kenntnisse in mindestens einer der folgenden Sprachen: Java, Python, Kotlin",
  ]) {
    const fit = fitOf({ description: `${STACK}\n${choice}` });
    assert.deepEqual([fit.lowered_by, [...new Set(fit.missing?.filter(({ name }) => name !== "Artificial intelligence").map(({ strength }) => strength))]], [null, ["alternative"]], choice);
  }
  assert.equal(fitOf({ description: "Python, LLM and RAG.\n5+ years with one or more of Java, Kotlin, Rust" }).band, "possible", "one of three is missing");
  assert.deepEqual(fitOf({ description: `${STACK}\nStrong Python/FastAPI skills` }).missing?.map(({ strength }) => strength), ["must_have"], "a framework is no other way to know its language");
});

test("an uncertain fit is not poor because of skills", () => {
  const fit = (change: Partial<FoundVacancy> = {}) => fitOf({ title: "Engineer", description: "Must have: Java, Rust", ...change });
  assert.deepEqual([fit().is_uncertain, fit().band, fit().lowered_by], [true, "possible", null]);
  assert.equal(fit(at("Austin, TX")).band, "poor");
  assert.equal(fit({ title: "Sales Engineer" }).band, "poor");
});

test("hostile texts of the longest length take a short time", () => {
  const long = (text: string): string => text.repeat(Math.ceil(200_000 / text.length)).slice(0, 200_000);
  const spaces = " ".repeat(199_990);
  const texts = [
    "Java, ".repeat(33_000) + "Java or Go", "Python or ", "Python or Java, ", "Python/Java/", "one of Python, ", "one of ", "either ", `Ruby${spaces}. on`, `5${spaces}x Java`, `Java:${spaces}x`, `Java.${spaces}x`,
    `Java${"\u200b".repeat(199_000)}Go`, "](", "](a", "](a(b", "[a](b)", "\\*", "Java ](", "Java is a plus ", "Java is a plus, ", "5 years Java ", "5 years ", "strong ", "Strong Java, ", "nice to have: Java ", "ideally Java (", "Java (",
    "Java ((", "no Java, ", "no Java or ", "Java, no ", "Java is not required, ", "not ", "n't ", "@", "a@", "Java @", "www.", "https://", "x.net ", ".net", "C ", "C, ", "C+", "Go ", "Go. ", "Go: ", "\n", "\n ", "\r\n", "\t", "- Java\n",
    "Must have: Java. ", "Must have: ", "Nice to have:\n", ": ", ". ", "Java. ", "a", "\u0130 Java ", "backed by ", "backed by Java, ", "Backed by A, ", "Backed by A ", "CEO of Java ", "machine ", "machine learning ", "Excel Reporting ",
    "professional ", "professional experience ", "plus ", "a plus ", "a a plus Java ", "#", "Java'", "J.a.v.a.",
  ].map(long);
  // The first one warms up; the time is of this thread only.
  const tagged = marked(foundVacancy("Tag", { skills: ["Excel Reporting", "Machine Harbour"] }));
  for (const [i, text] of texts.entries()) {
    const start = process.threadCpuUsage();
    rankVacancies([tagged, marked(foundVacancy("Acorn", { description: text }))], CANDIDATE);
    const { user, system } = process.threadCpuUsage(start);
    assert.ok((user + system) / 1000 < 1000, `${JSON.stringify(text.slice(0, 20))} (${i}) took ${Math.round((user + system) / 1000)} ms`);
  }
  for (const text of ["Manager ", "Engineer, ", "Python or ", "front end ", " - "]) {
    const start = process.threadCpuUsage();
    rankVacancies([marked(foundVacancy("Acorn", { title: long(text), company: { ...foundVacancy("Acorn").company, name: long(text) }, skills: [long(text)] }))], CANDIDATE);
    assert.ok(process.threadCpuUsage(start).user / 1000 < 1000, text);
  }
});

test("a vacancy that cannot be read is unknown, and the others are ranked", () => {
  const good = foundVacancy("Acorn", { title: "AI Engineer", description: STACK });
  const bad = foundVacancy("Birch", { title: "AI Engineer", description: null as never, skills: ["Rust"] });
  const { vacancies, market } = rankVacancies([marked(bad), marked(good)], CANDIDATE);
  assert.deepEqual(vacancies.map(({ found_vacancy_id, fit }) => [found_vacancy_id, fit?.band, fit?.is_uncertain, fit?.skill_share]), [[good.id, "good", false, 1], [bad.id, "possible", true, null]]);
  assert.deepEqual([market.vacancies, market.without_skills], [2, 1]);
});

test("far less experience than the profile has is a fact of its own", () => {
  const fit = (min: number | null, max: number | null, own: number | null = 15) => fitOf({ years_of_experience: { min, max } }, { years_of_experience: own });
  assert.deepEqual([fit(0, 2).band, fit(0, 2).lowered_by, fit(0, 2).years.suits, fit(0, 2).years.asks_less], ["possible", ["less_experience"], "yes", true]);
  for (const { band, years } of [fit(2, 5), fit(2, null), fit(0, 2, 5), fit(0, 2, null)]) assert.deepEqual([band, years.asks_less], ["good", false]);
});

test("skills in a sentence about the company are not asked for", () => {
  assert.deepEqual(skillsOf("Backed by top investors such as SAP. We use Python."), ["Python"]);
  assert.deepEqual(skillsOf("Our founder was co-CEO of Salesforce. We use Python."), ["Python"]);
  assert.deepEqual(skillsOf("Trusted by Salesforce and others.\nExperience with Salesforce and Python."), ["Python", "Salesforce"]);
  assert.deepEqual(skillsOf("You have worked for clients such as SAP."), ["SAP"]);
  assert.deepEqual(skillsOf("Trusted by Acorn, Birch, Salesforce, and Zoom. SAP's recent strategic investment helps us."), []);
  assert.deepEqual(skillsOf("Founded in 2015, we build our platform with Python, Django and React."), ["Django", "Python", "React"]);
  assert.deepEqual(skillsOf("Work directly with the co-founders on our Python and React stack with PostgreSQL."), ["PostgreSQL", "Python", "React"]);
  assert.deepEqual(skillsOf("Reporting to the CTO of the company, write Python and Go"), ["Go", "Python"]);
  assert.deepEqual(skillsOf("Backed by SAP.", { skills: ["SAP"] }), ["SAP"], "a tag stays");
});

test("missing data lowers nothing", () => {
  const fit = fitOf({}, { target_roles: null, languages: null, places: { apply: null, current: null, relocation: null }, work_formats: null, years_of_experience: null });
  assert.equal(fit.band, "good");
  assert.deepEqual([fit.title.match, fit.country.suits, fit.work_format.suits, fit.language.suits, fit.years.suits, fit.lowered_by], ["unknown", "unknown", "unknown", "unknown", "unknown", null]);
  const known = fitOf({});
  assert.deepEqual([known.country.suits, known.work_format.suits, known.language.suits, known.years.suits, known.lowered_by], ["unknown", "unknown", "unknown", "unknown", null]);

  const without = fitOf({}, { skills: null });
  assert.deepEqual([without.band, without.is_uncertain, without.skill_share, without.covered], ["possible", true, null, null]);
});

test("few skills make the fit uncertain, not poor", () => {
  for (const description of ["We are kind.", "Rust and Kotlin", "Python and Git, Jira, Scrum"]) {
    const { band, is_uncertain } = fitOf({ description });
    assert.deepEqual([band, is_uncertain], ["possible", true], description);
  }
  assert.ok(fitOf({ description: "Python" }).score < fitOf({}).score);
  assert.ok(fitOf({ description: "Rust and Kotlin" }).score < fitOf({ description: "We are kind." }).score);
});

test("a long list of tags does not outweigh the text", () => {
  const skills = ["Java", "Kotlin", "PHP", "Scala", "Perl", "Terraform", "Ansible", "Jenkins", "Kafka", "Hadoop", "MongoDB", "Redis", "Angular", "Tableau"];
  const fit = fitOf({ skills });
  assert.deepEqual([fit.band, fit.skill_share, fit.missing?.length], ["good", 0.667, skills.length]);
  assert.equal(fitOf({ description: skills.join(", ") }).band, "poor", "the same list in the text does");
});

test("a title of another profession is a poor fit whatever the skills are", () => {
  const match = titleMatcherFor(["Senior AI Engineer", "Full-Stack Developer"]);
  const cases: [string, string][] = [
    ["AI Engineer", "wanted"],
    ["Staff Software Engineer, AI", "wanted"],
    ["Fullstack Engineer (m/w/d)", "wanted"],
    ["Generative AI Developer", "wanted"],
    ["Backend Engineer", "same_field"],
    ["Softwareentwickler", "same_field"],
    ["Software Engineer, Sales Tools", "same_field"],
    ["Data Scientist", "close"],
    ["Engineering Manager, AI", "close"],
    ["Head of Engineering", "close"],
    ["Technical Recruiter, AI", "other"],
    ["Sales Engineer, AI", "other"],
    ["Account Executive - AI", "other"],
    ["Product Manager, AI", "other"],
    ["Mechanical Engineer", "other"],
    ["Business Developer", "other"],
    ["AI Enthusiast", "unknown"],
    ["Consultant", "unknown"],
  ];
  for (const [title, expected] of cases) assert.equal(match(title), expected, title);
  assert.equal(titleMatcherFor(["Engineering Manager"])("Engineering Manager, Payments"), "wanted");
  assert.equal(titleMatcherFor(["Team Lead"])("Team Assistant"), "unknown");

  const recruiter = fitOf({ title: "Technical Recruiter" });
  assert.deepEqual([recruiter.band, recruiter.lowered_by, recruiter.skill_share], ["poor", ["title"], 1]);
  assert.equal(fitOf({ title: "Technical Recruiter", description: "We are kind." }).band, "poor");
  assert.equal(fitOf({ title: "Data Scientist" }).band, "possible");
});

test("a title with a skill the profile does not name is at most possible", () => {
  const java = fitOf({ title: "Java Engineer" });
  assert.deepEqual([java.band, java.lowered_by, java.missing?.[0]], ["possible", ["title_skill"], { name: "Java", state: "not_in_profile", named_in: "title", strength: "mentioned", through: null, is_general: false }]);
  assert.deepEqual(fitOf({ title: "Python Engineer" }).lowered_by, null);
});

test("countries come from free texts, and an unclear one is not a refusal", () => {
  const suits = (vacancy: Partial<FoundVacancy>, places: Partial<CandidateSummary["places"]> = {}): string =>
    fitOf(vacancy, { places: { ...CANDIDATE.places, ...places } }).country.suits;
  assert.equal(suits(at("Madrid")), "yes");
  assert.equal(suits(at("Remote - EMEA")), "yes");
  assert.equal(suits(at("Austin, TX")), "no");
  assert.equal(suits(at("Somewhere")), "unknown");
  assert.equal(suits(at("Porto, Portugal")), "unknown", "the profile lists other places, and the candidate lives here");
  assert.equal(suits(at("Porto, Portugal"), { apply: null }), "yes");
  assert.equal(suits(at("Austin, TX"), { apply: null }), "unknown");
  assert.equal(suits(at("Austin, TX"), { apply: ["Spain", "where the sea is"] }), "unknown");
  assert.equal(suits(at("Austin, TX"), { relocation: "Open to offers" }), "unknown");
  assert.equal(suits(at("Paris"), { relocation: "Ready to move to France" }), "yes");
  assert.equal(suits(at("Austin, TX"), { relocation: "Ready to move to France" }), "no");
  assert.equal(suits(at("Berlin"), { apply: ["EU"] }), "yes");
  const two = [posting("1", { locations: [{ text: "Austin, TX", city: null, country: "US" }] }), posting("2")];
  assert.equal(suits({ postings: two }), "unknown", "the place of one posting is not known");
  assert.deepEqual([fitOf(at("Austin, TX")).band, fitOf(at("Austin, TX")).lowered_by], ["possible", ["country"]]);
});

test("languages, work formats and years lower the fit only when they are known", () => {
  const language = (code: string): QuickFit["language"] => fitOf({ language: code }).language;
  assert.deepEqual(language("de"), { suits: "no", asked: "de", profile: "A2" });
  assert.deepEqual(language("fr"), { suits: "no", asked: "fr", profile: null });
  assert.equal(fitOf({ language: "en" }, { languages: [{ name: "Spanish", level: "native" }] }).language.suits, "unknown");
  assert.equal(fitOf({ language: "fr" }, { languages: [{ name: "Sea speech", level: "native" }] }).language.suits, "unknown");
  assert.equal(fitOf({ language: "nb" }, { languages: [{ name: "Norwegian", level: "B2" }] }).language.suits, "yes");

  assert.deepEqual(fitOf({ work_format: "on_site" }).lowered_by, ["work_format"]);
  assert.deepEqual(fitOf({ work_format: "on_site", language: "fr" }).band, "poor");
  const years = (min: number | null, max: number | null = null): unknown[] => {
    const fit = fitOf({ years_of_experience: { min, max } });
    return [fit.years.suits, fit.lowered_by];
  };
  assert.deepEqual(years(8), ["no", ["years"]]);
  assert.deepEqual(years(7), ["no", null], "one year less is no obstacle");
  assert.deepEqual(years(null, 3), ["yes", null]);
});

test("the better fit comes first, and other vacancies do not change it", () => {
  const good = foundVacancy("Acorn", { title: "AI Engineer", description: STACK });
  const field = foundVacancy("Birch", { title: "Backend Engineer", description: STACK });
  const kind = foundVacancy("Cedar", { title: "Consultant", description: "We are kind." });
  const twin = foundVacancy("Dune", { title: "Consultant", description: "We are kind." });
  const sales = foundVacancy("Elm", { title: "Sales Engineer", description: STACK });
  const names = (found: FoundVacancy[], candidate: CandidateSummary | null): string[] => rankVacancies(found.map((vacancy) => marked(vacancy)), candidate).vacancies.map(({ found_vacancy_id }) => found_vacancy_id);
  const mixed = [sales, kind, field, twin, good];
  assert.deepEqual(names(mixed, CANDIDATE), [good, field, kind, twin, sales].map(({ id }) => id));
  assert.deepEqual(names(mixed, null), mixed.map(({ id }) => id));

  const plain = foundVacancy("Fir", { title: "AI Engineer", description: `${STACK} Payments platform and Harbour logistics.` });
  const tagged = foundVacancy("Gum", { skills: ["Harbour logistics", "Payments platform"] });
  const alone = rankVacancies([marked(plain)], CANDIDATE).vacancies[0]!.fit;
  const together = rankVacancies([marked(tagged), marked(plain)], CANDIDATE);
  assert.deepEqual(together.vacancies.find(({ found_vacancy_id }) => found_vacancy_id === plain.id)?.fit, alone);
  assert.equal(together.market.skills?.find(({ name }) => name === "Harbour logistics")?.vacancies, 2);

  const text = foundVacancy("Hazel", { title: "AI Engineer", description: `${STACK} Knowledge of Excel Reporting, tide tables and Kafkaesque.`, skills: ["Tide Tables", "Kafkaesque"] });
  const tags = foundVacancy("Iris", { skills: ["Excel Reporting", "PostgreSQL Harbour", "TIDE TABLE", "kafkaesque", "Python, LLM"] });
  const both = rankVacancies([marked(tags), marked(text)], CANDIDATE);
  assert.deepEqual(both.vacancies.find(({ found_vacancy_id }) => found_vacancy_id === text.id)?.fit, rankVacancies([marked(text)], CANDIDATE).vacancies[0]!.fit);
  const count = (name: string) => both.market.skills?.find((skill) => skill.name === name)?.vacancies;
  assert.deepEqual(["Excel", "Excel Reporting", "TIDE TABLE", "Python"].map(count), [1, 2, 2, 2]);
});

test("a summary of another shape is refused", () => {
  const example = JSON.parse(readFileSync(new URL("../../contract/examples/candidate.example.json", import.meta.url), "utf8")) as CandidateSummary;
  assert.equal(rankVacancies([], example).vacancies.length, 0);
  assert.throws(() => rankVacancies([], { ...example, email: "a@example.com" } as never), /unknown key "email"/);
  assert.throws(() => rankVacancies([], { ...example, skills: [] }), ContractError);
  assert.throws(() => rankVacancies([], { ...example, skills: [...example.skills!, { name: "GraphQL", state: "backed" }] }), /duplicate "GraphQL"/);
});

function assessment(vacancy: FoundVacancy, change: Partial<Assessment> = {}): Assessment {
  const example = JSON.parse(readFileSync(new URL("../../contract/examples/assessment.example.json", import.meta.url), "utf8")) as Assessment;
  return { ...example, found_vacancy_id: vacancy.id, vacancy_sha256: vacancyHash(vacancy), candidate_sha256: candidateHash(CANDIDATE), ...change };
}

test("an assessment is outdated when what it was made from changes", () => {
  const vacancy = foundVacancy("Acorn");
  const made = assessment(vacancy);
  assert.equal(changesSince(made, vacancy, NOW.sha256), null);
  assert.equal(changesSince(made, { ...vacancy, last_seen_at: "2026-12-20T09:00:00Z", postings: [...vacancy.postings, posting("other")] }, NOW.sha256), null);
  assert.equal(changesSince(made, vacancy, candidateHash(Object.fromEntries(Object.entries(CANDIDATE).reverse()))), null, "the order of the keys says nothing");
  assert.deepEqual(changesSince(made, { ...vacancy, description: "Other text." }, NOW.sha256), { vacancy: true, candidate: false });
  assert.deepEqual(changesSince(made, { ...vacancy, ...at("Austin, TX") }, NOW.sha256), { vacancy: true, candidate: false });
  assert.deepEqual(changesSince(made, vacancy, candidateHash({ ...CANDIDATE, years_of_experience: 7 })), { vacancy: false, candidate: true });
  assert.deepEqual(changesSince(made, vacancy, null), { vacancy: false, candidate: true });
});

test("a group is ranked together with what a model said", (t) => {
  const { root, open } = rootWithGroup(t);
  const store = open();
  const [acorn, birch, cedar] = [foundVacancy("Acorn"), foundVacancy("Birch", { description: STACK }), foundVacancy("Cedar")];
  saveFoundToGroup(store, "group-a", [acorn, birch, cedar]);
  setMark(store, "group-a", { found_vacancy_id: cedar.id, mark: "hidden", vacancy_id: null });
  saveAssessments(store, "group-a", [assessment(acorn), assessment(birch, { vacancy_sha256: "0".repeat(64) })]);
  const { vacancies, market } = rankGroup(store, root, "group-a", NOW);
  assert.equal(vacancies[0]?.found_vacancy_id, birch.id);
  assert.equal(market.vacancies, 2);
  const state = new Map(vacancies.map(({ found_vacancy_id, mark, assessment: made, outdated }) => [found_vacancy_id, [mark, made?.fit ?? null, outdated]]));
  assert.deepEqual(state.get(acorn.id), ["new", "good", null]);
  assert.deepEqual(state.get(birch.id), ["new", "good", { vacancy: true, candidate: false }]);
  assert.deepEqual(state.get(cedar.id), ["hidden", null, null]);
  assert.equal(rankGroup(store, root, "group-a", null).vacancies[0]?.fit, null);
});

/** Vacancies as a source gives them: long texts that differ, and 25 tags each, of which most are in few vacancies. */
function manyVacancies(count: number): MarkedVacancy[] {
  let seed = 7;
  const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  const syllables = "har bour lin tel mor sa vi ko pra den lu mi ros ta ver ne bi cal du fo".split(" ");
  const word = (n: number): string => syllables[n % 20]! + syllables[Math.floor(n / 20) % 20]! + syllables[Math.floor(n / 400) % 20]!;
  const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
  const names = SKILL_ENTRIES.map(({ name }) => name);
  const topics = ["Agent", "Data", "Cloud", "Model", "Platform", "AI", "Security", "Production"];
  const tags = Array.from({ length: 5000 }, (_, i) => (i < names.length ? names[i]! : `${topics[i % topics.length]} ${capital(word(i))}${i % 3 === 0 ? " Systems" : ""}`));
  const common = "we you will the a with and of for in our team to build that is on not work as an or data product your use experience AI cloud from".split(" ");
  return Array.from({ length: count }, (_, i) => {
    const parts: string[] = [];
    for (let length = 0; length < 5000; length += parts.at(-1)!.length + 1) {
      const kind = next(20);
      parts.push(kind < 11 ? common[next(common.length)]! : kind < 18 ? word(next(8000)) : kind === 18 ? `${names[next(names.length)]!},` : next(3) === 0 ? "\n\n-" : `${tags[next(tags.length)]!}.`);
    }
    const skills = [...new Set(Array.from({ length: 25 }, () => tags[next(4) === 0 ? next(names.length) : next(tags.length)]!))];
    return marked(foundVacancy(`Company ${i}`, { title: "AI Engineer", description: parts.join(" "), skills, ...at("Berlin, Germany") }));
  });
}

test("the time of a ranking does not grow faster than the number of vacancies and tags", () => {
  const found = manyVacancies(1000);
  const few = found.slice(0, 250);
  assert.ok(new Set(found.flatMap(({ vacancy }) => vacancy.skills ?? [])).size > 4500);
  const timeOf = (vacancies: MarkedVacancy[]): number => {
    const start = process.threadCpuUsage();
    rankVacancies(vacancies, CANDIDATE);
    const { user, system } = process.threadCpuUsage(start);
    return (user + system) / 1000;
  };
  timeOf(few);
  // Compared with itself, because a limit in seconds fails on a slow or busy computer. The best of several, taken by turns.
  const times = [1, 2, 3, 4].map(() => [timeOf(few), timeOf(found)] as const);
  const [short, long] = [Math.min(...times.map(([time]) => time)), Math.min(...times.map(([, time]) => time))];
  // Four times as many: about 4 when it grows evenly, 16 when each is compared with each.
  assert.ok(long / short < 7, `${Math.round(short)} ms for 250, ${Math.round(long)} ms for 1000`);
});

test("a kind of software before the noun makes a title engineering", () => {
  const match = titleMatcherFor(["AI Engineer"]);
  for (const title of ["Business Intelligence Developer", "Business Applications Developer", "Real Estate Software Engineer", "Industrial Software Engineer", "Audio Software Engineer", "Manufacturing Software Engineer", "Process Automation Engineer",
    "Sales Platform Engineer", "Electronic Trading Developer", "Manufacturing Data Engineer", "Audio Softwareentwickler"]) assert.equal(match(title), "same_field", title);
  for (const title of ["Sales Engineer", "Business Developer", "Real Estate Developer", "Process Engineer", "Industrial Engineer", "Audio Engineer", "Mechanical Design Engineer", "Technical Sales Engineer"]) assert.equal(match(title), "other", title);
});
