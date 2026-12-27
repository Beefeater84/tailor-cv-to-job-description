// The profession a job title names, compared with the roles the candidate looks for. Skills alone put a recruiter for
// Python developers next to a Python developer.
import { words } from "../contract/index.ts";

/** Null: the title does not say, or names a profession this file does not know. */
type Profession = string | null;

const list = (text: string): Set<string> => new Set(text.split(" "));

/** Endings too, because some languages write one word: "Softwareentwickler". */
const ENGINEER = /(?:^|.)(?:engineer|developer|programmer|entwickler(?:in)?|ingenieur(?:in|e)?|programmierer(?:in)?|developpeu(?:r|se)|desarrollador|desenvolvedor|programador|ingeniero|engenheiro|programista|sviluppatore|ontwikkelaar|utvecklare|udvikler|coder|swe|sde|devops|sre)$/;

const NOUNS: Record<string, Set<string>> = {
  engineering: list("architect cto"),
  data: list("scientist researcher analyst statistician"),
  design: list("designer illustrator"),
  hr: list("recruiter sourcer headhunter"),
  sales: list("salesperson seller"),
  marketing: list("marketer copywriter evangelist"),
  advocacy: list("advocate devrel"),
  finance: list("accountant auditor bookkeeper controller"),
  legal: list("lawyer counsel paralegal attorney"),
  content: list("writer editor journalist translator annotator"),
  education: list("teacher instructor tutor lecturer professor"),
  health: list("nurse physician doctor therapist pharmacist"),
  trade: list("driver electrician mechanic technician welder cook chef"),
};

/** What the words before the noun make of it: a sales engineer sells. */
const BEFORE_ENGINEER: [string, Set<string>][] = [
  ["sales", list("sales presales")],
  ["support", list("support helpdesk")],
  ["physical engineering", list("mechanical electrical electronic electronics civil structural chemical manufacturing industrial process hvac aerospace marine audio sound hardware mining petroleum packaging estate")],
  ["sales", list("business")],
];
/** Directly before the noun they make it software, whatever it is for: "Sales Platform Engineer", "Audio Software Engineer". */
const SOFTWARE = list("software data intelligence applications application app apps platform automation trading web backend frontend fullstack cloud ai ml llm security api apis mobile");
/** These nouns only write code: "Electronic Trading Developer". */
const WRITES_CODE = /(?:developer|programmer|entwickler(?:in)?|programmierer(?:in)?|coder)$/;
const BEFORE_MANAGER: [string, Set<string>][] = [
  ["product", list("product")],
  ["project", list("project program programme delivery")],
  ["management", list("engineering development software technical platform technology it")],
  ["sales", list("sales account partnerships partner business")],
  ["support", list("support success")],
  ["marketing", list("marketing brand content community growth social")],
  ["hr", list("talent people hr recruiting recruitment")],
  ["finance", list("finance financial")],
  ["office", list("office facilities")],
];
const MANAGERS = list("manager head director vp president chief lead leader owner");
const SALES = list("executive representative");

const byWords = (table: [string, Set<string>][], near: string[]): Profession => table.find(([, known]) => near.some((word) => known.has(word)))?.[0] ?? null;

function professionAt(parts: string[], i: number, all: string[]): Profession {
  const word = parts[i]!;
  const before = parts.slice(Math.max(0, i - 2), i);
  if (ENGINEER.test(word)) {
    if (word.startsWith("software") || SOFTWARE.has(before.at(-1) ?? "")) return "engineering";
    return byWords(BEFORE_ENGINEER, WRITES_CODE.test(word) ? before.slice(-1) : before) ?? "engineering";
  }
  if (MANAGERS.has(word)) {
    if (word === "owner") return before.includes("product") ? "product" : null;
    // "Tech Lead" writes code; "Head of Engineering" and "Manager, Software Engineering" say what they manage later.
    if (word === "lead" && before.some((each) => /^(?:tech|technical|frontend|backend|fullstack|software|development|engineering|ai)$/.test(each))) return "engineering";
    return byWords(BEFORE_MANAGER, before.slice(-1)) ?? (word === "lead" || word === "leader" ? null : byWords(BEFORE_MANAGER, all));
  }
  if (SALES.has(word)) return before.some((each) => /^(?:account|sales|development|business)$/.test(each)) ? "sales" : null;
  if (word === "analyst" && before.some((each) => /^(?:financial|finance|credit|investment)$/.test(each))) return "finance";
  if (word === "analyst" && before.includes("business")) return "business analysis";
  if (word === "researcher" && before.some((each) => /^(?:ux|user|design|market)$/.test(each))) return "design";
  if (word === "architect" && before.some((each) => /^(?:interior|landscape|naval)$/.test(each))) return "building";
  return Object.entries(NOUNS).find(([, nouns]) => nouns.has(word))?.[0] ?? null;
}

const titleParts = (title: string): string[] => title.slice(0, LONGEST_TITLE).split(/[,|()[\]:;/\u2013\u2014]|\s-\s|\s(?:for|of|at|in|with)\s/i);

/** The main word of a title is the last one of its first part: "Software Engineer, Sales Tools" is an engineer. */
function professionOf(title: string): Profession {
  const all = titleWords(title);
  for (const part of titleParts(title)) {
    const parts = titleWords(part);
    for (let i = parts.length - 1; i >= 0; i--) {
      const profession = professionAt(parts, i, all);
      if (profession) return profession;
    }
  }
  if (all.includes("talent") && all.includes("acquisition")) return "hr";
  if (all.includes("customer") && all.includes("support")) return "support";
  return null;
}

/** Longer ones are no titles. */
const LONGEST_TITLE = 300;

/** One way to write what titles write in several. */
function titleWords(title: string): string[] {
  const text = words(title.slice(0, LONGEST_TITLE))
    .join(" ")
    .replace(/\bfront end\b/g, "frontend")
    .replace(/\bback end\b/g, "backend")
    .replace(/\bfull stack\b/g, "fullstack")
    .replace(/\bdev ops\b/g, "devops")
    .replace(/\bpre sales\b/g, "presales")
    .replace(/\bmachine learning\b/g, "ml")
    .replace(/\b(?:artificial intelligence|genai|gen ai|generative ai)\b/g, "ai");
  return text.split(" ").filter(Boolean);
}

const LEVELS = list("junior middle mid senior sr jr lead staff principal expert intern trainee working student associate entry level i ii iii iv the a and of for in");
const sameWord = (word: string): string => (ENGINEER.test(word) && !/^(?:devops|sre)$/.test(word) ? "engineer" : word);

/** The words of a title that say what the work is. */
function roleWords(title: string): string[] {
  const all = titleWords(title).map(sameWord);
  // In "Lead AI Engineer" it is a level, in "Team Lead" it is the role.
  const isLead = !all.includes("engineer");
  return all.filter((word) => !LEVELS.has(word) || (isLead && word === "lead"));
}

/** Professions that people move between: the skills carry over, the work differs. */
const CLOSE: [string, string][] = [
  ["engineering", "data"],
  ["engineering", "management"],
  ["engineering", "advocacy"],
  ["engineering", "support"],
  ["product", "project"],
  ["product", "management"],
  ["project", "management"],
  ["product", "business analysis"],
  ["project", "business analysis"],
  ["data", "business analysis"],
];

const isClose = (one: string, other: string): boolean => CLOSE.some(([a, b]) => (a === one && b === other) || (a === other && b === one));

export type TitleMatch = "wanted" | "same_field" | "close" | "other" | "unknown";

/**
 * How a job title relates to the wanted roles. wanted: it has all words of a role apart from the level. same_field: the
 * same profession. close: one that people move to. other: a different profession.
 */
export function titleMatcherFor(roles: string[] | null): (title: string) => TitleMatch {
  const wanted = (roles ?? []).map((role) => ({ profession: professionOf(role), words: roleWords(role) }));
  const professions = new Set(wanted.flatMap(({ profession }) => profession ?? []));
  return (title) => {
    if (wanted.length === 0) return "unknown";
    const profession = professionOf(title);
    const own = new Set(titleWords(title).map(sameWord));
    const isNamed = wanted.some((role) => role.words.length > 0 && role.words.every((word) => own.has(word)) && (!profession || !role.profession || role.profession === profession));
    if (isNamed) return "wanted";
    if (profession === null || professions.size === 0) return "unknown";
    if (professions.has(profession)) return "same_field";
    return [...professions].some((other) => isClose(profession, other)) ? "close" : "other";
  };
}

/** A title, read once and compared with many. */
export interface ComparedTitle {
  profession: Profession;
  words: Set<string>;
  /** Without the team, the place and the like: "AI Engineer" of "AI Engineer, Search | Berlin". */
  main: string[];
}

export type TitleLikeness = "same" | "same_field" | "close" | "other" | "unknown";

/** Alone they say nothing about the work. */
const isAnyWork = (role: string[]): boolean => role.length === 0 || (role.length === 1 && role[0] === "engineer");

export function comparedTitle(title: string): ComparedTitle {
  const all = roleWords(title);
  const main = roleWords(titleParts(title).find((part) => professionOf(part) !== null) ?? title);
  // "Engineer, AI Platform"
  return { profession: professionOf(title), words: new Set(all), main: isAnyWork(main) ? all : main };
}

/** How the jobs of two titles relate, whatever their level. same: one has all words of the other. The rest is as in `TitleMatch`. */
export function titleLikeness(a: ComparedTitle, b: ComparedTitle): TitleLikeness {
  const has = ({ words }: ComparedTitle, { main }: ComparedTitle): boolean => !isAnyWork(main) && main.every((word) => words.has(word));
  if ((a.profession === b.profession || a.profession === null || b.profession === null) && (has(a, b) || has(b, a))) return "same";
  if (a.profession === null || b.profession === null) return "unknown";
  if (a.profession === b.profession) return "same_field";
  return isClose(a.profession, b.profession) ? "close" : "other";
}

const ANY_WORK = list(
  "engineer developer programmer entwickler entwicklerin ingenieur ingenieurin architect manager head director lead leader owner officer specialist consultant analyst expert coordinator assistant associate " +
    "administrator designer researcher scientist software it tech technology technical ai ml data remote job",
);

/** Whether a search for this title finds nearly any vacancy: "Senior Engineer", "Manager". */
export function isBroadTitle(title: string): boolean {
  const role = titleWords(title).filter((word) => !LEVELS.has(word) || word === "lead");
  return role.length === 0 || (role.length === 1 && ANY_WORK.has(role[0]!));
}
