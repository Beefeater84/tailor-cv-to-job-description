// The commands, with sources that ask nobody.
// Cases:
// - filters: saved from a file that leaves out keys, shown, and refused when they break the contract;
// - the way of a person: cost, a search, a repeat, runs, the found list, export, marks;
// - a paid source needs --max-cost, and the output says its maximum; --basis refuses an old price; --json gives one JSON value;
// - the exit code is 1 for a source that fails and 2 for wrong arguments; a wrong data folder is not created;
// - text of a source cannot control the terminal;
// - `cli.ts` runs as a process of its own.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { VacancySource } from "../collect/index.ts";
import { BILLING, MAPS, collected } from "../collect/testing.ts";
import { fakeSource, freeSource, paidSource, rootWithGroup, writeGroup } from "../run/testing.ts";
import { main } from "./index.ts";

function setUp(t: Parameters<typeof rootWithGroup>[0], ...sources: VacancySource[]) {
  const { root } = rootWithGroup(t);
  const file = join(root, "filters.json");
  writeFileSync(file, `\ufeff${JSON.stringify({ titles_include: ["Engineer"], limit: 50 })}`);
  const run = async (...args: string[]): Promise<{ code: number; out: string; err: string }> => {
    const out: string[] = [];
    const err: string[] = [];
    const host = { out: (line: string) => void out.push(line), err: (line: string) => void err.push(line), sources: () => sources, signal: new AbortController().signal };
    const code = await main([...args, "--data", root], host);
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  return { root, file, run };
}

const opening = (id: string, title: string, value: string) => collected(id, { title, text: { format: "text", value } });

test("filters are saved, shown and checked", async (t) => {
  const { root, file, run } = setUp(t);
  assert.match((await run("search:filters", "group-a")).out, /no filters yet/);
  assert.equal((await run("search:filters", "group-a", file)).code, 0);
  const shown = JSON.parse((await run("search:filters", "group-a", "--json")).out) as Record<string, unknown>;
  assert.deepEqual([shown.titles_include, shown.countries, shown.schema_version], [["Engineer"], null, "1.0"]);

  writeFileSync(file, JSON.stringify({ titles_include: ["Engineer"], limit: 50, country: "PT" }));
  const wrong = await run("search:filters", "group-a", file);
  assert.equal(wrong.code, 1);
  assert.match(wrong.err, /country/);
  assert.match((await run("search:filters", "group-b", file)).err, /There is no group "group-b"/);
  assert.equal(existsSync(join(root, "groups", "group-b")), false);
});

test("a person searches, looks and takes a vacancy", async (t) => {
  const { root, file, run } = setUp(t, freeSource("board", { postings: [opening("1", "Billing Engineer", BILLING), opening("2", "Map Engineer", MAPS)], skipped: 0 }));
  await run("search:filters", "group-a", file);
  assert.match((await run("search:cost", "group-a")).out, /^board: free/);
  const first = await run("search:run", "group-a");
  assert.equal(first.code, 0);
  assert.match(first.out, /succeeded {2}free\n {2}received 2, added to the group 2, already in the group 0/);
  assert.match((await run("search:run", "group-a")).out, /received 2, added to the group 0, already in the group 2/);
  assert.equal((JSON.parse((await run("search:runs", "group-a", "--json")).out) as unknown[]).length, 2);

  const list = JSON.parse((await run("search:found", "group-a", "--json")).out) as { vacancy: { id: string; description?: string } }[];
  const ids = list.map(({ vacancy }) => vacancy.id).sort();
  assert.deepEqual([ids.length, list[0]!.vacancy.description], [2, undefined]);
  const [billing, map] = ids as [string, string];
  assert.match((await run("search:found", "group-a", billing)).out, /invoices, refunds/);

  const path = (await run("search:export", "group-a", billing)).out;
  assert.equal((JSON.parse(readFileSync(path, "utf8")) as { extracted_by: string }).extracted_by, "api");
  assert.equal((await run("search:export", "group-a", billing, "--out", file)).code, 1);

  assert.match((await run("search:mark", "group-a", "taken", billing, "--vacancy", "vacancy-1")).err, /is not in the group/);
  writeGroup(root, "group-a", ["vacancy-1"]);
  assert.equal((await run("search:mark", "group-a", "taken", billing, "--vacancy", "vacancy-1")).code, 0);
  assert.equal((await run("search:mark", "group-a", "hidden", map, "nobody")).code, 1);
  assert.match((await run("search:found", "group-a", "--mark", "hidden")).out, /^0 vacancies/);
  assert.equal((await run("search:mark", "group-a", "hidden", map)).code, 0);
  // The group says what is in it: a vacancy that was removed from it is new again.
  assert.match((await run("search:found", "group-a", "--mark", "taken")).out, /\[taken\] Billing Engineer/);
  writeGroup(root, "group-a");
  assert.match((await run("search:found", "group-a", "--mark", "taken")).out, /^0 vacancies/);
  assert.match((await run("search:found", "group-a", billing)).out, /^\[new\]/);
  assert.match((await run("search:found", "group-a", "--mark", "hidden")).out, /\[hidden\] Map Engineer, Acorn[^]*1 vacancies/);
});

test("a paid source needs --max-cost", async (t) => {
  const { file, run } = setUp(t, paidSource("paid", 1.51, { postings: [collected("1")], skipped: 0 }), freeSource("board"));
  await run("search:filters", "group-a", file);
  assert.match((await run("search:cost", "group-a")).out, /^paid: at most 1\.51 USD/);
  const free = await run("search:run", "group-a");
  assert.equal(free.code, 0);
  assert.match(free.out, /paid {2}skipped\n {2}Costs money/);
  assert.equal((await run("search:run", "group-a", "--source", "paid")).code, 1);
  assert.equal((await run("search:run", "group-a", "--max-cost", "1.5")).code, 1);
  const paid = await run("search:run", "group-a", "--max-cost", "1.51");
  assert.equal(paid.code, 0);
  assert.match(paid.out, /costs at most 1\.51 USD[^]*cost 0\.76 USD of at most 1\.51/);
  const again = JSON.parse((await run("search:run", "group-a", "--max-cost", "2", "--json")).out) as { outcome: string; run: { since: string | null } }[];
  assert.deepEqual(again.map(({ outcome }) => outcome), ["succeeded", "succeeded"]);
  assert.notEqual(again[0]!.run.since, null);

  const [{ basis }] = JSON.parse((await run("search:cost", "group-a", "--source", "paid", "--json")).out) as [{ basis: string }];
  const accepted = ["search:run", "group-a", "--source", "paid", "--max-cost", "2", "--basis", `paid:${basis}`, "--json"];
  assert.equal((await run(...accepted)).code, 0);
  const outdated = await run(...accepted);
  assert.equal(outdated.code, 1);
  assert.equal((JSON.parse(outdated.out) as { refusal: string }[])[0]!.refusal, "outdated_price");
});

test("exit codes", async (t) => {
  const broken = fakeSource("broken", 0, async function* () {
    yield { postings: [collected("1")], skipped: 0 };
    throw new Error("Down\u001b[2J");
  });
  const { root, file, run } = setUp(t, broken, freeSource("board"));
  await run("search:filters", "group-a", file);
  const failed = await run("search:run", "group-a");
  assert.equal(failed.code, 1);
  assert.match(failed.out, /error: Down \[2J/);
  assert.match(failed.out, /board-\S+ {2}succeeded/);
  for (const args of [
    ["search:run"],
    ["search:run", "group-a", "--source", "nobody"],
    ["search:run", "group-a", "--max-cost", "1,60"],
    ["search:run", "group-a", "--max-cost", "0"],
    ["search:run", "group-a", "--basis", "board"],
    ["search:mark", "group-a", "seen", "x"],
    ["search:mark", "group-a", "taken", "x"],
    ["search:nothing"],
  ]) {
    assert.equal((await run(...args)).code, 2, args.join(" "));
  }
  assert.equal((await run("search:continue", "nothing")).code, 1);
  const missing = join(root, "missing");
  assert.match((await run("search:runs", "--data", missing)).out, /No runs/, "the last --data wins");
  const lines: string[] = [];
  assert.equal(await main(["search:runs", "--data", missing], { out: () => {}, err: (line) => void lines.push(line), sources: () => [], signal: new AbortController().signal }), 1);
  assert.match(lines[0]!, /There is no data folder/);
  assert.equal(existsSync(missing), false);
});

test("the command line runs as a process", async (t) => {
  const { root, file } = setUp(t);
  const cli = fileURLToPath(new URL("../cli.ts", import.meta.url));
  const start = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", "tsx", cli, ...args, "--data", root]);
  const { stdout, stderr } = await start("search:filters", "group-a", file);
  assert.match(stdout, /titles_include +Engineer/);
  assert.equal(stderr, "");
});
