// "Every fact is backed" (ADR 43): what code can check of it. The agent judges the meaning of every text after that.
import { hasTerm, profileUnits } from "../contract/index.ts";
import { isBacked } from "../profile/changes.ts";
import type { Check, CheckContext, Outcome } from "./check.ts";
import { PASS, fail } from "./check.ts";
import type { Line } from "./text.ts";
import { numbersIn, sourceNumbers } from "../text/numbers.ts";
import { offsetIn, unitTexts, wordsOf, zoneOffsets } from "./text.ts";

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The numbers of a line that none of its units gives. */
export function unbackedNumbers(line: Line, { profile, computed }: CheckContext): string[] {
  const known = sourceNumbers(unitTexts(profile, line.units));
  // Computed values: the years of all jobs together, and how many units the line counts.
  if (computed.total_years !== null && line.units.some((ref) => ref === "person" || ref.startsWith("job-"))) {
    known.add(computed.total_years);
    // With a date given as a year the total is a middle value: the next year is as right.
    if ((profile.jobs ?? []).some(({ roles }) => roles.some(({ period }) => /^\d{4}$/.test(period.start) || /^\d{4}$/.test(period.end)))) known.add(computed.total_years + 1);
  }
  for (const prefix of ["job-", "prj-"]) {
    const count = line.units.filter((ref) => ref.startsWith(prefix)).length;
    if (count > 1) known.add(count);
  }
  return numbersIn(line.text).flatMap(({ text, values }) => (values.some((value) => known.has(value)) ? [] : [text]));
}

function lineFact(line: Line, context: CheckContext): Outcome {
  const numbers = unbackedNumbers(line, context);
  if (numbers.length > 0) return fail(`Not in the units the text names: ${numbers.map((number) => `"${number}"`).join(", ")}.`, numbers[0]);
  const { profile } = context;
  const unbacked = (profile.skills ?? []).filter((skill) => line.units.includes(skill.id) && !isBacked(skill, profile));
  if (unbacked.length > 0) return fail(`"${unbacked[0]?.name}" has no job or project behind it and no decision of the candidate.`, line.text);
  return PASS;
}

function locationFact({ cv, profile: { search } }: CheckContext): Outcome {
  const { city, time_zone: zone, work_format: format } = cv.header.location;
  if (city !== null) {
    const places = [search.current_city, ...(search.apply_locations ?? [])].filter((place) => place !== null);
    // "Lisbon (Portugal)" and "Lisbon, Portugal" are one place.
    const plain = (place: string): string => wordsOf(place).join(" ");
    if (!places.some((place) => same(place, city) || hasTerm(plain(place), plain(city)) || hasTerm(plain(city), plain(place)))) return fail("The profile names no such city.", city);
  }
  if (zone !== null) {
    if (search.time_zone === null) return fail("The profile has no time zone.", zone);
    const offset = offsetIn(zone);
    const offsets = zoneOffsets(search.time_zone);
    if (offset !== null && offsets && !offsets.includes(offset)) return fail(`The time zone of the profile is ${search.time_zone}.`, zone);
  }
  if (format !== null) {
    const formats: [RegExp, string][] = [
      [/\bremote/i, "remote"],
      [/\bhybrid/i, "hybrid"],
      // The office days of a hybrid job are no job on site.
      [/\bhybrid/i.test(format) ? /\bon[- ]?site only/i : /\bon[- ]?site|\boffice/i, "on_site"],
    ];
    const wrong = formats.find(([pattern, name]) => pattern.test(format) && !(search.work_formats as string[] | null)?.includes(name));
    if (wrong) return fail(`The profile does not name the work format "${wrong[1]}".`, format);
    if (/relocat/i.test(format) && search.relocation === null) return fail("The profile says nothing about relocation.", format);
  }
  return PASS;
}

/** One check for every text: code first, then the agent unless the text is only the name of its unit. */
export function factChecks(context: CheckContext): Check[] {
  const labels = new Map(profileUnits(context.profile).map(({ ref, label }) => [ref, label]));
  const base = { rule: null, whole: false, requirements: [], pdf: null, factual: false };
  const location = context.cv.header.location;
  const located = locationFact(context);
  const checks: Check[] = context.lines.map((line) => {
    const code = lineFact(line, context);
    const isName = line.kind === "skill" && line.units.some((ref) => same(labels.get(ref) ?? "", line.text));
    return { ...base, place: line.at, at: [line.at], units: line.units, code, ask: isName ? null : { scope: { text: line.text, units: line.units, owner: line.owner } } };
  });
  if (location.city ?? location.time_zone ?? location.work_format) {
    checks.splice(1, 0, { ...base, place: "/header/location", at: ["/header/location"], units: location.units, code: located, ask: { scope: location } });
  }
  return checks;
}
