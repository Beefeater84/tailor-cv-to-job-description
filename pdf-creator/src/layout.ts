// Turns a tailored CV into the rows of the page, in print order. The template draws the rows, and the check of the
// finished PDF looks for the same texts in the same order.
import type { Job, Line, Period, Project, TailoredCv } from "./cv.ts";
import { mailHref, phoneHref, shortUrl, webHref } from "./links.ts";

/** A text of the CV. `path` is a JSON pointer into cv.json. */
export interface Span {
  path: string;
  text: string;
  /** undefined: not a link. null: the CV has a link here that is not safe to use. */
  href?: string | null;
}

export type RowKind =
  | "name"
  | "title"
  | "contacts"
  | "section"
  | "entry"
  | "position"
  | "paragraph"
  | "note"
  | "bullet"
  | "inline";

/** One paragraph, heading or bullet. Its spans are separated by SEPARATOR; `right` stands at the right edge of the first line. */
export interface Row {
  kind: RowKind;
  spans: Span[];
  right: Span | null;
}

export const SEPARATOR = " · ";

/** Lists with mostly longer items are printed as bullets: a run of long items is hard to skim. */
const MAX_INLINE_ITEM = 60;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(date: string): string {
  const [year = "", month] = date.split("-");
  return month === undefined ? year : `${MONTHS[Number(month) - 1]} ${year}`;
}

/** "Apr 2023 – present", "2018 – Jun 2020"; one date when the period starts and ends with it. */
export function formatPeriod({ start, end }: Period): string {
  return start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;
}

const row = (kind: RowKind, spans: Span[], right: Span | null = null): Row => ({ kind, spans, right });

const period = (path: string, value: Period | null): Span | null => value && { path, text: formatPeriod(value) };

const lines = (kind: RowKind, path: string, items: Line[] | null): Row[] =>
  (items ?? []).map(({ text }, i) => row(kind, [{ path: `${path}/${i}/text`, text }]));

function list(path: string, items: Line[]): Row[] {
  const long = items.filter(({ text }) => text.length > MAX_INLINE_ITEM).length;
  if (long * 2 > items.length) return lines("bullet", path, items);
  return [row("inline", items.map(({ text }, i) => ({ path: `${path}/${i}/text`, text })))];
}

function header({ name, title, location, contacts }: TailoredCv["header"]): Row[] {
  const at = "/header/contacts";
  const spans: (Span | null)[] = [
    ...(["city", "time_zone", "work_format"] as const).map((key) => {
      const text = location[key];
      return text === null ? null : { path: `/header/location/${key}`, text };
    }),
    contacts.phone === null ? null : { path: `${at}/phone`, text: contacts.phone, href: phoneHref(contacts.phone) },
    contacts.email === null ? null : { path: `${at}/email`, text: contacts.email, href: mailHref(contacts.email) },
    ...(["linkedin", "github"] as const).map((key) => {
      const url = contacts[key];
      return url === null ? null : { path: `${at}/${key}`, text: shortUrl(url), href: webHref(url) };
    }),
  ];
  const shown = spans.filter((span) => span !== null);
  return [
    row("name", [{ path: "/header/name", text: name }]),
    row("title", [{ path: "/header/title/text", text: title.text }]),
    ...(shown.length > 0 ? [row("contacts", shown)] : []),
  ];
}

function job(path: string, { company, positions, intro, bullets }: Job): Row[] {
  const [first, ...others] = positions.map(({ title, period: value }, i) => ({
    title: { path: `${path}/positions/${i}/title`, text: title },
    period: { path: `${path}/positions/${i}/period`, text: formatPeriod(value) },
  }));
  if (!first) return [];
  const head = { path: `${path}/company`, text: company };
  return [
    // With one position its period stands beside the company; with several each has its own.
    ...(others.length === 0
      ? [row("entry", [head], first.period), row("position", [first.title])]
      : [row("entry", [head]), ...[first, ...others].map((position) => row("position", [position.title], position.period))]),
    ...(intro ? [row("paragraph", [{ path: `${path}/intro/text`, text: intro.text }])] : []),
    ...lines("bullet", `${path}/bullets`, bullets),
  ];
}

function project(path: string, { name, period: value, link, intro, bullets }: Project): Row[] {
  const spans: Span[] = [{ path: `${path}/name`, text: name }];
  if (link !== null) spans.push({ path: `${path}/link`, text: shortUrl(link), href: webHref(link) });
  return [
    row("entry", spans, period(`${path}/period`, value)),
    row("paragraph", [{ path: `${path}/intro/text`, text: intro.text }]),
    ...lines("bullet", `${path}/bullets`, bullets),
  ];
}

/** The rows of the CV in the order of GEN-06 with the section names of GEN-04. A section that is null is left out. */
export function layoutCv(cv: TailoredCv): Row[] {
  const section = <T>(key: string, name: string, items: T[] | null, rows: (items: T[]) => Row[]): Row[] =>
    // Capitals are in the text, not in the CSS, so the text of the PDF is what the page shows.
    items === null ? [] : [row("section", [{ path: `/${key}`, text: name.toUpperCase() }]), ...rows(items)];

  return [
    ...header(cv.header),
    ...section("summary", "Summary", cv.summary, (items) => lines("paragraph", "/summary", items)),
    ...section("competencies", "Competencies", cv.competencies, (items) => list("/competencies", items)),
    ...section("skills", "Skills", cv.skills, (items) => list("/skills", items)),
    ...section("experience", "Experience", cv.experience, (items) =>
      items.flatMap((entry, i) => {
        const path = `/experience/${i}`;
        if (entry.type === "job") return job(path, entry);
        return [row("note", [{ path: `${path}/text`, text: entry.text }], period(`${path}/period`, entry.period))];
      }),
    ),
    ...section("projects", "Projects", cv.projects, (items) => items.flatMap((entry, i) => project(`/projects/${i}`, entry))),
    ...section("education", "Education", cv.education, (items) =>
      items.map(({ title, institution, year }, i) => {
        const path = `/education/${i}`;
        const spans = [{ path: `${path}/title`, text: title }];
        if (institution !== null) spans.push({ path: `${path}/institution`, text: institution });
        return row("note", spans, year === null ? null : { path: `${path}/year`, text: year });
      }),
    ),
    ...section("hobbies", "Hobbies", cv.hobbies, (items) => list("/hobbies", items)),
  ];
}

/** Links of the CV that are printed as text only, because their scheme is not allowed or they are not an address. */
export function unsafeLinks(rows: Row[]): Span[] {
  return rows.flatMap(({ spans }) => spans).filter(({ href }) => href === null);
}
