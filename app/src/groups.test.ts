// The groups over HTTP on the example data; the terminal is played by the test.
// Cases:
// - the page and its scripts are served with a strict policy;
// - a group: vacancies, requirements with counts, quotes and match, the CV, its report and PDF;
// - done when: create a group, add a vacancy, the CV turns stale, Claude Code is started;
// - refused: another Host, another Origin, a form, a long body, unknown paths and ids, other methods;
// - the task for Claude Code: addresses go through a file, the command line has safe characters only, no paid key;
// - the task of reading the found vacancies: fixed words and the group, only with a profile;
// - broken files are shown and break nothing else; an address of a vacancy that is no web address is no link.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { prepareLaunch, rankingLaunch, similarLaunch, terminalStart, vacancyUrls } from "../../tailor-cv/src/groups/index.ts";
import { listGroups, readGroup } from "../../tailor-cv/src/storage/index.ts";
import { GROUP, KESTREL, NIMBUS, check } from "../../tailor-cv/src/testing/index.ts";
import type { Loose } from "../../tailor-cv/src/testing/index.ts";
import { ownOrigin } from "./http.ts";
import { emptyRoot, exampleRoot, openPage, raw } from "./testing.ts";

test("the page and its scripts are served", async (t) => {
  const { url } = await openPage(t, emptyRoot(t));
  for (const [path, type] of [["", "text/html"], ["assets/style.css", "text/css"], ["assets/groups.css", "text/css"], [`groups/${GROUP}`, "text/html"], ["groups/not-there", "text/html"], ["assets/groups.js", "text/javascript"], ["assets/dom.js", "text/javascript"], ...["groups-dom", "search-panel", "search-view", "name-picker", "found-list", "found-view"].map((name) => [`assets/${name}.js`, "text/javascript"] as const)] as const) {
    const response = await fetch(url + path);
    assert.ok(response.headers.get("content-type")?.startsWith(type), path);
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'; script-src 'self'/);
    await response.text();
  }
});

test("a group with its vacancies, requirements and CV", async (t) => {
  const root = exampleRoot(t);
  const { url, get } = await openPage(t, root);
  const [entry] = (await get("api/groups")).groups;
  assert.deepEqual([entry.id, entry.vacancies, entry.next, entry.error], [GROUP, 3, "check", null]);
  await check(root);
  const group = await get(`api/groups/${GROUP}`);
  assert.deepEqual([group.next.step, group.cv.state, group.report.state, group.report.verdict, group.pdf], ["pdf", "current", "current", "passed", null]);
  assert.equal(group.vacancies.length, 3);
  const { list, vacancy_count } = group.requirements;
  assert.equal(vacancy_count, 3);
  for (const { count, quotes, status } of list) assert.deepEqual([quotes.length >= count, ["covered", "partial", "gap"].includes(status)], [true, true]);
  assert.ok(list.some(({ status, shown_by }: Loose) => status === "covered" && shown_by.length > 0));

  // A PDF that is no print of this CV is there, but marked.
  assert.equal((await fetch(`${url}groups/${GROUP}/CV.pdf`)).status, 404);
  writeFileSync(join(root, "groups", GROUP, "CV.pdf"), "%PDF old");
  assert.equal((await get(`api/groups/${GROUP}`)).pdf.current, false);
  const pdf = await fetch(`${url}groups/${GROUP}/CV.pdf?old`);
  assert.deepEqual([pdf.headers.get("content-type"), await pdf.text()], ["application/pdf", "%PDF old"]);
});

test("create a group, change it, and start Claude Code", async (t) => {
  const root = exampleRoot(t);
  const { get, post, launches } = await openPage(t, root);
  const made = await post("api/groups", { name: "Senior Developer: AI first" });
  assert.equal(made.code, 200);
  const id = made.body.id as string;
  assert.equal((await get(`api/groups/${id}`)).next.step, "vacancies");
  assert.equal((await post(`api/groups/${id}/rename`, { name: "Senior AI" })).code, 200);
  await post(`api/groups/${id}/add`, { ids: [KESTREL, NIMBUS] });
  await post(`api/groups/${id}/remove`, { ids: [NIMBUS] });
  const saved = readGroup(root, id);
  assert.deepEqual([saved?.name, saved?.vacancy_ids], ["Senior AI", [KESTREL]]);

  // A new vacancy: the CV and the counts are stale, and still shown.
  await post(`api/groups/${GROUP}/add`, { ids: [KESTREL] });
  const group = await get(`api/groups/${GROUP}`);
  assert.deepEqual([group.vacancies.length, group.cv.state, group.requirements.state, group.requirements.vacancy_count, group.next.step], [4, "stale", "stale", 3, "requirements"]);
  const started = await post(`api/groups/${GROUP}/run`, {});
  assert.deepEqual([started.code, started.body.opened, launches.length], [200, true, 1]);
  assert.ok(started.body.command.startsWith("env -u ANTHROPIC_API_KEY"));
  assert.equal(launches[0]?.prompt, `/tailor-cv From the groups page. Group ${GROUP}: follow next until it is done`);
});

test("what must be refused", async (t) => {
  const root = exampleRoot(t);
  const { url, post, launches } = await openPage(t, root);
  const port = new URL(url).port;
  const withHost = async (host: string): Promise<number> => (await raw(url, "/api/groups", { host })).code;
  assert.deepEqual([await withHost("evil.example"), await withHost(`evil.example:${port}`), await withHost(`localhost:${port}`)], [403, 403, 200]);
  const code = async (path: string, body: unknown, headers?: Record<string, string>): Promise<number> => (await post(path, body, headers)).code;
  const run = `api/groups/${GROUP}/run`;
  assert.equal(await code(run, {}, { Origin: "http://evil.example" }), 403);
  assert.equal(await code(run, {}, { Origin: `http://localhost:${port}` }), 403);
  assert.equal((await fetch(url + run, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 403);
  assert.equal(await code(run, "a=b", { "Content-Type": "application/x-www-form-urlencoded" }), 415);
  assert.equal(await code(run, "[]"), 400);
  assert.equal(await code(run, { urls: ["x".repeat(70_000)] }), 413);
  assert.equal(await code(run, { urls: ["file:///C:/secret"] }), 400);
  assert.equal(await code("api/groups/no-such-group/run", {}), 404);
  assert.equal(await code("api/groups/con/run", {}), 400);
  assert.equal(await code("api/groups", { name: "  " }), 400);
  assert.equal(await code("api/groups", { name: 5 }), 400);
  assert.equal(await code(`api/groups/${GROUP}/add`, { ids: ["../profile"] }), 400);
  assert.equal(await code(`api/groups/${GROUP}`, {}), 405);
  assert.equal(await code("api/nothing", {}), 404);
  assert.equal((await fetch(url + run, { method: "DELETE" })).status, 405);
  for (const path of ["api/groups/no-such-group", "groups/..%2Fprofile/CV.pdf", `groups/${GROUP}/cv.json`, "assets/server.ts"]) assert.equal((await fetch(url + path)).status, 404, path);
  assert.equal(launches.length, 0);
  assert.equal(listGroups(root).length, 1);
});

test("the task for Claude Code", (t) => {
  const root = exampleRoot(t);
  const now = new Date("2026-12-25T10:00:00.123Z");
  const hostile = 'https://jobs.example.com/1?a=1&calc.exe&b="%PATH%"|x^y';
  const urls = vacancyUrls([` ${hostile} `, "https://jobs.example.com/2", "https://jobs.example.com/2"]);
  assert.equal(urls.length, 2);
  const launch = prepareLaunch(root, GROUP, urls, now);
  assert.equal(launch.prompt, `/tailor-cv From the groups page. Group ${GROUP}: add the vacancies of work/page-20261225100000123.json to it, then follow next until it is done`);
  assert.deepEqual(JSON.parse(readFileSync(join(root, "work", "page-20261225100000123.json"), "utf8")), { group_id: GROUP, urls });
  assert.throws(() => vacancyUrls(["javascript:alert(1)"]), /Not a web address/);
  assert.throws(() => vacancyUrls(Array(21).fill("https://a.example")), /at most 20/);

  const env = { ComSpec: "C:\\cmd.exe", Path: "x", ANTHROPIC_API_KEY: "k", APIFY_TOKEN: "a", CLAUDECODE: "1", CLAUDE_CODE_MESSAGING_TOKEN: "m", CLAUDE_PID: "1", CLAUDE_CONFIG_DIR: "c", CLAUDE_CODE_GIT_BASH_PATH: "g" };
  const start = terminalStart(root, launch, "win32", env);
  assert.deepEqual(start?.args, ["/d", "/s", "/c", `"start "Tailor CV" cmd.exe /d /k claude "${launch.prompt}""`]);
  assert.deepEqual(start?.env, { ComSpec: "C:\\cmd.exe", Path: "x", CLAUDE_CONFIG_DIR: "c", CLAUDE_CODE_GIT_BASH_PATH: "g", TAILOR_CV_DATA: root });
  assert.equal(terminalStart(root, launch, "linux", env), null);
  assert.match(prepareLaunch(root, GROUP, []).command, /^env .*-u APIFY_TOKEN /);
  assert.ok(prepareLaunch(root, GROUP, []).command.includes(` TAILOR_CV_DATA='${root}' claude "/tailor-cv `));
});

test("Claude Code is started to read the found vacancies", async (t) => {
  const root = exampleRoot(t);
  const { post, launches } = await openPage(t, root);
  const assess = `api/groups/${GROUP}/assess`;
  const started = await post(assess, { urls: ["https://jobs.example.com/1"], total: "9 & calc.exe" });
  assert.deepEqual([started.code, started.body.opened], [200, true]);
  assert.deepEqual(launches.map(({ prompt }) => prompt), [`/rank-vacancies From the groups page. Group ${GROUP}: read its best found vacancies`], "nothing of the request is in it");
  assert.match(rankingLaunch(root, GROUP).command, /^env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u APIFY_TOKEN TAILOR_CV_DATA=/);
  assert.equal(similarLaunch(root, GROUP).prompt, `/similar-vacancies From the groups page. Group ${GROUP}: propose filters from its vacancies`);
  assert.throws(() => similarLaunch(root, "no-such-group"), /not found/);
  assert.equal((await post(assess, {}, { Origin: "http://evil.example" })).code, 403);
  assert.equal((await post("api/groups/no-such-group/assess", {})).code, 404);
  assert.equal((await post("api/groups/con/assess", {})).code, 400);
  rmSync(join(root, "profile"), { recursive: true });
  assert.equal((await post(assess, {})).code, 409, "without a profile there is nothing to compare with");
  assert.equal(launches.length, 1);
});

test("broken files are shown and break nothing else", async (t) => {
  const root = exampleRoot(t);
  const { get } = await openPage(t, root);
  mkdirSync(join(root, "groups", "broken"));
  writeFileSync(join(root, "groups", "broken", "group.json"), "{");
  writeFileSync(join(root, "groups", GROUP, "requirements.json"), "{");
  const { groups } = await get("api/groups");
  assert.deepEqual(groups.map(({ id }: Loose) => id), [GROUP, "broken"]);
  assert.ok(groups[1].error);
  assert.ok((await get("api/groups/broken")).error);
  const group = await get(`api/groups/${GROUP}`);
  assert.deepEqual([group.requirements, group.vacancies.length, group.cv.state], [null, 3, "stale"]);
  assert.ok(group.broken.requirements);
  assert.equal(group.broken.cv, null);
});

test("a group that does not fit its files leaves the others alone", async (t) => {
  const spoil: ((root: string) => void)[] = [
    (root) => rmSync(join(root, "vacancies", NIMBUS, "vacancy.json")),
    (root) => {
      const path = join(root, "groups", GROUP, "group.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), vacancy_ids: [NIMBUS, "con"] }));
    },
    (root) => {
      rmSync(join(root, "groups", GROUP, "cv.json"));
      mkdirSync(join(root, "groups", GROUP, "cv.json"));
    },
  ];
  t.mock.method(console, "error", () => {});
  for (const change of spoil) {
    const root = exampleRoot(t);
    const { get, post } = await openPage(t, root);
    await post("api/groups", { name: "Healthy" });
    change(root);
    const { groups } = await get("api/groups");
    assert.deepEqual(groups.map(({ id, error }: Loose) => [id, error === null]), [["healthy", true], [GROUP, false]]);
    const group = await get(`api/groups/${GROUP}`);
    assert.ok(group.error && group.vacancies.length > 0);
  }
});

test("a group whose own file cannot be read, and states nobody can tell", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const root = exampleRoot(t);
  const { get } = await openPage(t, root);
  mkdirSync(join(root, "groups", "locked", "group.json"), { recursive: true });
  const { groups } = await get("api/groups");
  assert.deepEqual(groups.map(({ id, error }: Loose) => [id, error === null]), [[GROUP, true], ["locked", false]]);
  await get("api/groups/locked");
  await get("api/groups/locked");
  // Once at most: another test of this process may have logged the same text.
  assert.equal((await get("api/groups/locked")).unreadable, true);
  assert.ok(log.mock.callCount() <= 1);
  rmSync(join(root, "vacancies", NIMBUS, "vacancy.json"));
  const group = await get(`api/groups/${GROUP}`);
  assert.deepEqual([group.unreadable, group.cv.state, group.requirements.state, group.vacancies.map(({ analysis }: Loose) => analysis)], [false, "unknown", "unknown", ["unknown", "unknown", "unknown"]]);
});

test("the port 80 is not in the Host of a browser", () => {
  assert.deepEqual([ownOrigin("localhost", 80), ownOrigin("127.0.0.1:80", 80), ownOrigin("localhost", 4781)], ["http://localhost", "http://127.0.0.1:80", null]);
});
