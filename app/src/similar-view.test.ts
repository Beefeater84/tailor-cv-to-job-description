// The words of the look-alike search: similarity never sounds like fit, and a window that proposes always ends.
// Cases: a row in each band, the vacancy that is an example itself, an opened one; examples of different kinds; the button
// for one, some and many vacancies; working, silent, answered, outdated; the form keeps what is not proposed, also a saved
// filter the proposal leaves open; the lines above the form, with an example that is gone; reasons of set, open, kept and
// replaced filters.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SearchFilters } from "../../vacancy-search/src/contract/index.ts";
import type { ComparedExample, SimilarityBand } from "../../vacancy-search/src/rank/index.ts";
import { SILENT_MS } from "./public/rank-view.js";
import { closestText, proposalLines, proposedForm, reasonOf, similarWords, unlikeText, windowWords } from "./public/similar-view.js";
import type { RankedView } from "./rank/index.ts";
import type { ProposalView, SimilarView } from "./similar/index.ts";

const example = (id: string, company: string, band: SimilarityBand | null = "similar"): ComparedExample => ({ id, title: "Full-Stack Engineer", company, is_comparable: true, closest: band && { example: "x", band } });
const examples = [example("a", "Acorn"), example("b", "Birch")];
const similar = (change: Partial<NonNullable<RankedView["similarity"]>> = {}, same_as: string | null = null): RankedView => ({
  id: "1", band: null, estimate: null, assessment: null, same_as,
  similarity: same_as ? null : { band: "very_similar", example: "a", shared_skills: ["TypeScript", "MCP", "LLM evaluation"], title: "same", seniority: "different", work_format: "same", ...change },
});
const row = (ranked: RankedView): string => {
  const words = similarWords(ranked, examples)!;
  return words.label + words.text;
};

test("a row says what it shares and with which vacancy", () => {
  assert.equal(row(similar()), "Very similar to Full-Stack Engineer, Acorn: TypeScript, MCP, LLM evaluation");
  assert.equal(row(similar({ band: "similar", example: "b", shared_skills: ["A", "B", "C", "D", "E", "F"] })), "Similar to Full-Stack Engineer, Birch: A, B, C, D, E");
  assert.equal(row(similar({ band: "little", title: "other" })), "Little in common with the vacancies of the group: another kind of work.");
  assert.equal(row(similar({ band: "unknown" })), "Too little text to compare with the vacancies of the group.");
  assert.equal(row(similar({}, "b")), "The same vacancy as Full-Stack Engineer, Birch, which is in the group.");
  assert.equal(similarWords({ ...similar(), similarity: null }, []), null);
  assert.equal(similarWords(undefined, examples), null);
  const long = similarWords(similar(), [{ ...examples[0]!, title: "Engineer ".repeat(40) }])!.text;
  assert.ok(long.length < 140 && long.includes("…"));
  assert.equal(closestText(similar(), examples), "The same kind of title, another level and the same work format.");
  assert.match(closestText(similar({ band: "little" }), examples)!, /^The closest one is Full-Stack Engineer, Acorn\. Both name TypeScript, MCP and LLM evaluation\. The same/);
  assert.match(closestText(similar({ band: "unknown", shared_skills: null, title: "unknown", seniority: "unknown", work_format: "unknown" }), examples)!, /share no skill we know\.$/);
});

test("vacancies of different kinds are named", () => {
  assert.deepEqual([unlikeText(examples, 2), unlikeText([example("a", "Acorn", null)], 1), unlikeText([], 0)], ["", "", ""]);
  assert.match(unlikeText([...examples, example("c", "Cedar", "little")], 3), /^Little in common with the others: Full-Stack Engineer, Cedar\. .*broad/);
  assert.match(unlikeText([example("a", "Acorn", "little"), example("b", "Birch", "little")], 2), /^These vacancies have little in common/);
  assert.equal(unlikeText([example("c", "Cedar", "little"), ...examples], 2), "", "only the newest are read");
});

const since = "2026-12-27T09:00:00.000Z";
const at = (ms: number): Date => new Date(Date.parse(since) + ms);
const proposal = (change: Partial<ProposalView> = {}): ProposalView => ({
  filters: { titles_include: ["AI Engineer"], titles_exclude: null, countries: ["PT"], work_formats: null, company_size: null, years_of_experience: null, languages: null },
  reasons: { titles_include: "Both are called so.", titles_exclude: null, countries: "Both are in Portugal.", work_formats: "One is hybrid, one remote.", company_size: null, years_of_experience: null, languages: null },
  summary: "AI work.", proposed_at: at(1000).toISOString(), is_outdated: false, examples: [{ name: "AI Engineer, Acorn" }, { name: null }], titles_not_met: null, read: [{ name: "AI Engineer, Acorn", filter: "countries", quote: "<b>Lisbon</b>" }], ...change,
});
const view = (change: Partial<SimilarView> = {}): SimilarView => ({ started: null, now: 0, touched_at: null, examples: 3, reads: 3, proposal: null, ...change });
const started = { since, wanted: 3 };

test("the button, and the window, which always ends", () => {
  const states = (change: Partial<SimilarView>, date = at(2000)) => {
    const { state, button } = windowWords(view(change), "", date);
    return [state, button];
  };
  assert.deepEqual(states({ examples: 0, reads: 0 }), ["hidden", null]);
  assert.deepEqual(states({ examples: 1, reads: 1 }), ["idle", "Find similar to this vacancy"]);
  assert.deepEqual(states({}), ["idle", "Find similar to these vacancies"]);
  const { note } = windowWords(view({ examples: 8, reads: 5 }), "Cedar is unlike.", at(0));
  assert.match(note, /the newest 5 of the 8 vacancies .*own window and uses your Claude subscription\. 3 to 5 similar ones work best\. Cedar is unlike\.$/);
  assert.deepEqual(states({ started }), ["going", null]);
  assert.deepEqual(states({ started }, at(SILENT_MS + 1)), ["silent", "Find similar to these vacancies"]);
  const touched = (ms: number) => ({ now: 3, touched_at: at(ms).toISOString() });
  assert.deepEqual(states({ started, ...touched(60_000) }, at(SILENT_MS + 1)), ["going", null], "it has begun");
  assert.deepEqual(states({ started, ...touched(60_000) }, at(SILENT_MS + 60_001)), ["silent", "Find similar to these vacancies"], "an open folder alone is no sign of life");
  assert.deepEqual(states(touched(0), at(SILENT_MS + 1)), ["silent", "Find similar to these vacancies"], "also when it was started in another way");
  assert.deepEqual(states({ ...touched(0), proposal: proposal() }, at(SILENT_MS + 1)), ["silent", null]);
  assert.deepEqual([windowWords(view(touched(0)), "", at(SILENT_MS + 1)).canClose, windowWords(view({ started }), "", at(SILENT_MS + 1)).canClose, windowWords(view(), "", at(0)).canClose], [true, false, false]);
  assert.match(windowWords(view({ now: 3 }), "", at(0)).status, /reading 3 vacancies/);
  assert.deepEqual(states({ started, proposal: proposal() }), ["hidden", null], "answered");
  assert.deepEqual(states({ started, proposal: proposal({ is_outdated: true }) }), ["idle", "Find similar to these vacancies"]);
  assert.deepEqual(states({ started: { since: at(1500).toISOString(), wanted: 3 }, proposal: proposal({ is_outdated: true }) }), ["going", null], "asked again");
});

test("a proposal in the form", () => {
  const saved = { schema_version: "1.0" as const, titles_include: ["Captain"], titles_exclude: ["Intern"], countries: ["ES"], work_formats: null, company_size: null, years_of_experience: null, languages: null, posted_within_days: 7, companies_exclude: ["Oak"], exclude_agencies: true as const, limit: 40 };
  const form = proposedForm(saved, proposal().filters);
  assert.deepEqual([form.titles, form.withoutTitles, form.countries, form.days, form.limit, form.withoutCompanies, form.noAgencies], ["AI Engineer", "Intern", ["PT"], "7", "40", "Oak", true], "an open filter does not clear the saved one");
  assert.deepEqual([proposedForm(null, proposal().filters).days, proposedForm(null, proposal().filters).limit], ["", "100"]);

  const texts = (change: Partial<ProposalView>, unlike = ""): string => proposalLines(proposal(change), true, unlike).map(({ text }) => text).join("\n");
  assert.match(texts({}, "Cedar is unlike."), /^AI work\.\nMade from: AI Engineer, Acorn; one more vacancy\.\nCedar is unlike\.\n.*saved filters stay until/);
  assert.match(texts({ is_outdated: true }, "Cedar is unlike."), /^The vacancies of the group have changed since\. You can still use/);
  assert.doesNotMatch(texts({ is_outdated: true }, "Cedar is unlike."), /Cedar/);
  assert.match(texts({ titles_not_met: [{ name: "Captain, Oak", reason: "Another job." }] }), /do not find Captain, Oak: Another job\./);

  const names = [{ code: "ES", name: "Spain" }];
  const quotes = [{ quote: "<b>Lisbon</b>", name: "AI Engineer, Acorn" }];
  const said = (field: Parameters<typeof reasonOf>[1], own: SearchFilters | null): string[] | undefined => reasonOf(proposal(), field, own, names)?.lines.map(({ label, text }) => `${label} ${text}`);
  assert.deepEqual(reasonOf(proposal(), "countries", null, names), { lines: [{ label: "Why:", text: "Both are in Portugal." }], quotes });
  assert.deepEqual(said("countries", saved), ["Why: Both are in Portugal.", "Your saved filter was: Spain"]);
  assert.deepEqual(said("countries", { ...saved, countries: ["PT"] }), ["Why: Both are in Portugal."], "the same as before");
  assert.deepEqual(said("titles", saved), ["Why: Both are called so.", "Your saved filter was: Captain"]);
  assert.deepEqual([said("formats", saved), said("size", saved)], [["Left open: One is hybrid, one remote."], undefined]);
  assert.deepEqual(said("withoutTitles", saved), ["Kept from your saved filters: The proposal leaves this open."]);
  const own = { ...saved, work_formats: ["remote" as const], company_size: { min: 50, max: null } };
  assert.deepEqual([said("formats", own), said("size", own)], [["Kept from your saved filters: The proposal leaves this open. One is hybrid, one remote."], ["Kept from your saved filters: The proposal leaves this open."]]);
});
