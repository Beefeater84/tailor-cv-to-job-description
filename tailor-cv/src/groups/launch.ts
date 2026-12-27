// Starts the connected agent for a group: Claude Code in a terminal window of its own, with the skill `tailor-cv`
// for the CV, `rank-vacancies` for reading its found vacancies, or `similar-vacancies` for filters from its vacancies.
// The candidate sees every step there, answers the questions and gives the permissions; the page runs no LLM step.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { requireGroup } from "../storage/read.ts";
import { StorageError, writeJson } from "../storage/files.ts";

/** The root of the repository, where Claude Code finds the skill. */
const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));
const MAX_URLS = 20;

/** Nothing else goes on the command line, so nothing in it can be read as a command of the shell. */
const SAFE = /^[A-Za-z0-9 .,:/_-]+$/;

export interface Launch {
  prompt: string;
  /** The same for a terminal of the user on macOS and Linux: with the data of this page and without the keys. */
  command: string;
}

/** The addresses of vacancies as the user gave them. They come from the page: only http and https. */
export function vacancyUrls(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_URLS) throw new StorageError("invalid_url", `Give a list of at most ${MAX_URLS} addresses`);
  const urls = value.map((entry: unknown) => {
    const url = typeof entry === "string" ? URL.parse(entry.trim()) : null;
    if (!url || !["http:", "https:"].includes(url.protocol)) throw new StorageError("invalid_url", `Not a web address: ${String(entry).slice(0, 200)}`);
    return url.href;
  });
  return [...new Set(urls)];
}

/** What Claude Code is asked to do. Addresses go through a file in `work/`: they never touch the command line. */
export function prepareLaunch(root: string, groupId: string, urls: string[], now = new Date()): Launch {
  const { id } = requireGroup(root, groupId);
  let task = "follow next until it is done";
  if (urls.length > 0) {
    const file = `page-${now.toISOString().replace(/\D/g, "")}.json`;
    mkdirSync(join(root, "work"), { recursive: true });
    writeJson(join(root, "work", file), { group_id: id, urls });
    task = `add the vacancies of work/${file} to it, then ${task}`;
  }
  return launchOf(root, `/tailor-cv From the groups page. Group ${id}: ${task}`);
}

/** Claude Code reads the best found vacancies of the group. The skill knows how many. */
export function rankingLaunch(root: string, groupId: string): Launch {
  return launchOf(root, `/rank-vacancies From the groups page. Group ${requireGroup(root, groupId).id}: read its best found vacancies`);
}

/** Claude Code proposes filters from the vacancies of the group. It saves none and starts no search. */
export function similarLaunch(root: string, groupId: string): Launch {
  return launchOf(root, `/similar-vacancies From the groups page. Group ${requireGroup(root, groupId).id}: propose filters from its vacancies`);
}

function launchOf(root: string, prompt: string): Launch {
  if (!SAFE.test(prompt)) throw new Error("The task for Claude Code has an unsafe character");
  const data = `'${resolve(root).replaceAll("'", "'\\''")}'`;
  return { prompt, command: `env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u APIFY_TOKEN TAILOR_CV_DATA=${data} claude "${prompt}"` };
}

export interface Start {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

/** How a terminal window with Claude Code is opened; null on a system this is not written for. */
export function terminalStart(root: string, { prompt }: Launch, platform = process.platform, env = process.env): Start | null {
  if (platform !== "win32") return null;
  const own: NodeJS.ProcessEnv = { ...env, TAILOR_CV_DATA: root };
  for (const name of Object.keys(own)) {
    // The subscription runs the steps, not a paid key, and the key of the paid search is not for an agent that reads pages
    // from outside. And a page started by Claude Code must not pass its session on.
    if (/^(?:APIFY_TOKEN|ANTHROPIC_(?:API_KEY|AUTH_TOKEN)|CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(?!OAUTH_TOKEN$|GIT_BASH_PATH$).*)$/i.test(name)) delete own[name];
  }
  return { file: env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", `"start "Tailor CV" cmd.exe /d /k claude "${prompt}""`], env: own };
}

/** Opens the window. Resolves with false when this system needs the command by hand. */
export async function openTerminal(root: string, launch: Launch): Promise<boolean> {
  const start = terminalStart(root, launch);
  if (!start) return false;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(start.file, start.args, { cwd: REPOSITORY, env: start.env, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`The terminal did not open (exit code ${code})`))));
  });
  return true;
}
