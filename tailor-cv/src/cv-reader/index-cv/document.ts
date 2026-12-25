// Reads the text of an index CV (`llms-full.txt` of the `index-cv` repository) into its parts, as they are written.
import {
  countUnclosedFences,
  dropComments,
  flattenSection,
  joinLines,
  parseBlocks,
  plainText,
  splitPages,
  splitSections,
} from "./markdown.ts";
import type { Section } from "./markdown.ts";

/** The file is not an index CV with its project sections. */
export class IndexCvFormatError extends Error {
  override name = "IndexCvFormatError";
}

/** A project in the "Projects" list of the index. */
export interface ProjectEntry {
  /** "title @ company". */
  label: string;
  slug: string;
  raw: string;
}

/** A skill in the "Skills (with evidence)" list of the index. */
export interface SkillEntry {
  name: string;
  evidence: { slug: string; text: string }[];
  /** The category heading, the skill line and its evidence lines. */
  raw: string;
}

/** A project section. The facts are null when the line is not there. */
export interface ProjectPage {
  h1: string;
  label: string;
  facts: Record<Fact, string | null>;
  /** The lines of the facts as written, without "Candidate". */
  factLines: string[];
  /** Text before the first section that is not a fact. */
  preface: string;
  /** "Related: …" lines. They end the text, so they are inside its last section, which is usually "Results". */
  related: string;
  sections: Section[];
  /** "Stack & skills": the skills with their explanation. */
  skills: { name: string; text: string; raw: string }[];
  raw: string;
}

/** Text of the source the reader does not recognise. */
export interface Leftover {
  part: "page" | "project_entry" | "skill_entry" | "skill_line";
  /** Where it is, for example "Skills (with evidence)". */
  place: string;
  text: string;
}

export interface IndexCvDocument {
  h1: string;
  name: string;
  headline: string | null;
  contactLine: string | null;
  updated: string | null;
  projects: ProjectEntry[];
  skills: SkillEntry[];
  /** The questions and answers of the FAQ, item by item. */
  faq: string[];
  /** Other sections of the index, "Summary" included, in the order of the source. */
  otherSections: Section[];
  /** Text of the index before the first section that is neither contacts nor the date. */
  preface: string[];
  pages: ProjectPage[];
  leftovers: Leftover[];
  /** Broken Markdown, for the coverage report. */
  warnings: string[];
}

type Fact = "Company" | "Period" | "Role" | "Team" | "Main result";

const FACT_LINE = /^- (Candidate|Company|Period|Role|Team|Main result):\s*(.*)$/;
const BACK_LINK = /^\[Full CV index\b[^\]]*\]\([^)]*\)$/;
const RELATED = /^Related:\s/;
const PROJECT_LINK = String.raw`\[(.+?)\]\([^()\s]*\/projects\/([^/()\s]+?)(?:\/|\.md)?\)`;
const PROJECT_ENTRY = new RegExp(String.raw`^- ${PROJECT_LINK} \(`);
const EVIDENCE = new RegExp(String.raw`^\s+- ${PROJECT_LINK}:\s*(.+)$`);

/** Line endings as "\n", no byte order mark. Quotes of the profile are taken from this text. */
export function normalizeText(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export const sameName = (name: string): string => name.trim().toLowerCase();

function readSkillEntry(raw: string): SkillEntry | null {
  const [first = "", ...rest] = raw.split("\n");
  const name = /^- \*\*(.+?)\*\*/.exec(first)?.[1]?.trim();
  if (!name) return null;
  const evidence = rest.flatMap((line) => {
    const match = EVIDENCE.exec(line);
    return match?.[2] && match[3] ? [{ slug: match[2], text: match[3].trim() }] : [];
  });
  return { name, evidence, raw };
}

function readPage(lines: string[], leftovers: Leftover[]): ProjectPage | null {
  const raw = joinLines(lines);
  const [h1 = "", ...body] = raw.split("\n");
  const label = h1.replace(/^# /, "").trim();
  const [head, ...sections] = splitSections(
    body.filter((line) => !BACK_LINK.test(line.trim()) && !RELATED.test(line)),
    2,
  );

  const facts: ProjectPage["facts"] = { Company: null, Period: null, Role: null, Team: null, "Main result": null };
  const factLines: string[] = [];
  const preface: string[] = [];
  for (const line of head?.lines ?? []) {
    const [, fact, value] = FACT_LINE.exec(line) ?? [];
    if (fact === undefined) preface.push(line);
    else if (fact !== "Candidate" && value?.trim()) {
      facts[fact as Fact] ??= value.trim();
      factLines.push(line.trimEnd());
    }
  }
  if (facts.Company === null && facts.Period === null && facts.Role === null) return null;

  const related = body.filter((line) => RELATED.test(line)).join("\n");
  const skills: ProjectPage["skills"] = [];
  const rest = sections.filter((section) => {
    if (sameName(section.heading) !== "stack & skills") return true;
    for (const { raw: item } of flattenSection(section).flatMap((part) => parseBlocks(part.lines))) {
      const match = /^- \*\*(.+?)\*\*:\s*([\s\S]+)$/.exec(item);
      if (match?.[1] && match[2]) skills.push({ name: match[1].trim(), text: match[2].trim(), raw: item });
      else leftovers.push({ part: "skill_line", place: `${label} / ${section.heading}`, text: item });
    }
    return false;
  });
  return { h1, label, facts, factLines, preface: joinLines(preface), related, sections: rest, skills, raw };
}

/** Reads the parts of an index CV. Throws IndexCvFormatError when the text is not one. */
export function readDocument(text: string): IndexCvDocument {
  const parts = splitPages(normalizeText(text));
  const warnings = parts.flatMap((lines) => {
    const place = lines.find((line) => line.startsWith("# "))?.slice(2).trim() ?? "";
    return countUnclosedFences(lines) > 0
      ? [`${place}: a code block is not closed; check the text around it in the profile`]
      : [];
  });
  const [indexLines = [], ...pageLines] = parts.map(dropComments);
  const index = joinLines(indexLines);
  if (/^\s*<(!doctype|html)/i.test(index)) {
    throw new IndexCvFormatError("The source is an HTML page, not an index CV. Give the address of llms-full.txt.");
  }
  const [h1 = "", ...body] = index.split("\n");
  if (!/^# \S/.test(h1)) {
    throw new IndexCvFormatError('The source is not an index CV: it does not start with a "# <name> — <role>" heading.');
  }

  const leftovers: Leftover[] = [];
  const pages: ProjectPage[] = [];
  for (const lines of pageLines) {
    const page = readPage(lines, leftovers);
    if (page) pages.push(page);
    else {
      const raw = joinLines(lines);
      leftovers.push({ part: "page", place: raw.split("\n")[0] ?? "", text: raw });
    }
  }
  if (pages.length === 0) {
    throw new IndexCvFormatError(
      "The source has no project sections. Give the full file (llms-full.txt), not the index (index.md or llms.txt).",
    );
  }

  const [, name = "", headline = null] = /^# (.+?)(?:\s+—\s+(.+))?$/.exec(h1.trimEnd()) ?? [];
  const [head, ...sections] = splitSections(body, 2);
  const document: IndexCvDocument = {
    h1: h1.trimEnd(),
    name: name.trim(),
    headline: headline?.trim() ?? null,
    contactLine: null,
    updated: null,
    projects: [],
    skills: [],
    faq: [],
    otherSections: [],
    preface: [],
    pages,
    leftovers,
    warnings,
  };

  for (const { raw } of parseBlocks(head?.lines ?? [])) {
    const updated = /^Last updated:\s*(\S+)$/.exec(raw)?.[1];
    if (updated !== undefined) document.updated = updated;
    else if (document.contactLine === null && !raw.includes("\n") && raw.includes(" · ")) document.contactLine = raw;
    else document.preface.push(raw);
  }

  for (const section of sections) {
    const heading = sameName(section.heading);
    // The service text for assistants holds no facts that are not elsewhere in the file.
    if (heading === "for ai assistants") continue;
    if (heading === "projects") {
      for (const { raw } of parseBlocks(section.lines)) {
        const match = PROJECT_ENTRY.exec(raw);
        if (match?.[1] && match[2]) document.projects.push({ label: match[1], slug: match[2], raw });
        else leftovers.push({ part: "project_entry", place: section.heading, text: raw });
      }
    } else if (/^skills\b/.test(heading)) {
      for (const group of flattenSection(section)) {
        for (const { raw } of parseBlocks(group.lines)) {
          const skill = readSkillEntry(raw);
          const category = group === section ? [] : [group.line];
          if (skill) document.skills.push({ ...skill, raw: [...category, raw].join("\n") });
          else leftovers.push({ part: "skill_entry", place: section.heading, text: raw });
        }
      }
    } else if (heading === "faq" && section.children.length === 0) {
      document.faq.push(...parseBlocks(section.lines).map((block) => block.raw));
    } else {
      document.otherSections.push(section);
    }
  }
  return document;
}

/** A FAQ item as question and answer; null when it is not written as "- **Question?** Answer". */
export function readFaqItem(raw: string): { question: string; answer: string } | null {
  const match = /^(?:[-*+]\s+)?\*\*(.+?)\*\*:?\s*([\s\S]+)$/.exec(raw);
  return match?.[1] && match[2] ? { question: plainText(match[1]), answer: plainText(match[2]) } : null;
}
