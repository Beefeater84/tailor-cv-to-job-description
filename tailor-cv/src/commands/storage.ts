// The commands of `data/`: vacancies, groups and the results of the writer's steps. Each is a thin layer over
// `src/storage/`. All take `--data <dir>`; the default is `data/` at the root of the repository or TAILOR_CV_DATA.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  addToGroup,
  addVacancy,
  analysisStatus,
  answerVacancy,
  confirmGroup,
  createGroup,
  defaultDataRoot,
  deleteGroup,
  groupStatus,
  listGroups,
  listVacancies,
  openItems,
  readAnalysis,
  readCv,
  readRequirements,
  readVacancy,
  refreshRequirements,
  removeFromGroup,
  renameGroup,
  saveAnalysis,
  saveCv,
  saveMatch,
  saveRequirements,
} from "../storage/index.ts";
import type { StepStatus } from "../storage/index.ts";
import type { GroupRequirements } from "../contract/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";

interface Call {
  root: string;
  /** The positional arguments; the declared minimum is present. */
  args: string[];
  flags: Set<string>;
}

interface Definition {
  name: string;
  /** Usage without `--data`. */
  usage: string;
  summary: string;
  /** Number of positional arguments: least and most. */
  count: [number, number];
  flags?: string[];
  run(call: Call): void | Promise<void>;
}

function command({ name, usage, summary, count, flags = [], run }: Definition): Command {
  return {
    name,
    usage: `${usage} [--data <dir>]`.trim(),
    summary,
    async run(argv) {
      const { values, positionals } = (() => {
        try {
          return parseArgs({
            args: argv,
            allowPositionals: true,
            options: { data: { type: "string" }, ...Object.fromEntries(flags.map((flag) => [flag, { type: "boolean" as const }])) },
          });
        } catch (error) {
          throw new UsageError(error instanceof Error ? error.message : String(error));
        }
      })();
      if (values.data === "") throw new UsageError("--data needs a directory");
      if (positionals.length < count[0] || positionals.length > count[1]) throw new UsageError("Wrong number of arguments");
      const given: Record<string, unknown> = values;
      await run({
        root: resolve(values.data ?? defaultDataRoot()),
        args: positionals,
        flags: new Set(flags.filter((flag) => given[flag] === true)),
      });
      return 0;
    },
  };
}

async function readInput(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try {
    // PowerShell 5.1 writes a byte order mark.
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`, { cause: error });
  }
}

/** Answers from a file; without a file only `--rest` makes sense. */
async function readAnswers(path: string | undefined, rest: boolean): Promise<never[]> {
  if (path === undefined && !rest) throw new UsageError("Give a file with answers, --rest, or both");
  // The storage checks the shape.
  return (path === undefined ? [] : await readInput(path)) as never[];
}

function printStep(name: string, { state, reasons }: StepStatus): void {
  console.log(`${name.padEnd(14)}${state}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}`);
}

function printRequirements({ requirements, vacancy_count }: GroupRequirements): void {
  for (const { id, text, vacancy_count: count, must_have_count, priority } of requirements) {
    console.log(`${count} of ${vacancy_count}  ${priority.padEnd(12)}  must-have in ${must_have_count}  ${id}  ${text}`);
  }
}

export const STORAGE_COMMANDS: Command[] = [
  command({
    name: "vacancy:add",
    usage: "<vacancy.json> [<group-id>]",
    summary: "copy a vacancy of the vacancy reader into data/ and optionally put it in a group; prints its id",
    count: [1, 2],
    async run({ root, args: [path = "", groupId] }) {
      const { id, status } = addVacancy(root, await readInput(path));
      console.error(status);
      if (groupId !== undefined) addToGroup(root, groupId, [id]);
      console.log(id);
    },
  }),
  command({
    name: "vacancy:list",
    usage: "",
    summary: "list the saved vacancies",
    count: [0, 0],
    run({ root }) {
      for (const id of listVacancies(root)) {
        const analysis = readAnalysis(root, id);
        const vacancy = readVacancy(root, id);
        const title = analysis?.title?.value ?? vacancy?.title ?? "(no title)";
        console.log(`${id}  analysis ${analysisStatus(root, id).state}  ${title}  ${vacancy?.source_url ?? ""}`);
      }
    },
  }),
  command({
    name: "vacancy:answer",
    usage: "<vacancy-id> [<answers.json>] [--rest]",
    summary: "save the candidate's answers about a vacancy; --rest confirms the other proposals and skips the other missing values",
    count: [1, 2],
    flags: ["rest"],
    async run({ root, args: [id = "", path], flags }) {
      const rest = flags.has("rest");
      const { review } = answerVacancy(root, id, await readAnswers(path, rest), { rest });
      console.log(`${review?.length ?? 0} answers saved for ${id}`);
    },
  }),
  command({
    name: "analysis:save",
    usage: "<vacancy-id> <draft.json>",
    summary: "check the analysis of a vacancy and save it",
    count: [2, 2],
    async run({ root, args: [id = "", path = ""] }) {
      const { requirements } = saveAnalysis(root, id, await readInput(path));
      console.log(`${requirements.length} requirements saved for ${id}`);
    },
  }),
  command({
    name: "group:create",
    usage: "<name>",
    summary: "create an empty group; prints its id",
    count: [1, 1],
    run({ root, args: [name = ""] }) {
      console.log(createGroup(root, name).id);
    },
  }),
  command({
    name: "group:rename",
    usage: "<group-id> <name>",
    summary: "rename a group; its id stays",
    count: [2, 2],
    run({ root, args: [id = "", name = ""] }) {
      console.log(renameGroup(root, id, name).name);
    },
  }),
  command({
    name: "group:delete",
    usage: "<group-id> [--with-cv]",
    summary: "delete a group, not its vacancies; --with-cv is needed when the group has a CV",
    count: [1, 1],
    flags: ["with-cv"],
    run({ root, args: [id = ""], flags }) {
      if (!flags.has("with-cv") && readCv(root, id)) {
        throw new Error(`The group ${id} has a CV, which would be deleted with its history. Use --with-cv to delete them too.`);
      }
      deleteGroup(root, id);
      console.log(`Deleted the group ${id}`);
    },
  }),
  command({
    name: "group:add",
    usage: "<group-id> <vacancy-id>...",
    summary: "add saved vacancies to a group",
    count: [2, Infinity],
    run({ root, args: [id = "", ...vacancyIds] }) {
      console.log(`${addToGroup(root, id, vacancyIds).vacancy_ids?.length ?? 0} vacancies in ${id}`);
    },
  }),
  command({
    name: "group:remove",
    usage: "<group-id> <vacancy-id>...",
    summary: "take vacancies out of a group; they stay saved",
    count: [2, Infinity],
    run({ root, args: [id = "", ...vacancyIds] }) {
      console.log(`${removeFromGroup(root, id, vacancyIds).vacancy_ids?.length ?? 0} vacancies in ${id}`);
    },
  }),
  command({
    name: "group:list",
    usage: "",
    summary: "list the groups",
    count: [0, 0],
    run({ root }) {
      for (const { id, name, vacancy_ids } of listGroups(root)) console.log(`${id}  ${vacancy_ids?.length ?? 0} vacancies  ${name}`);
    },
  }),
  command({
    name: "group:status",
    usage: "<group-id>",
    summary: "show which results of a group are missing, current or stale, and the merged requirements with counts",
    count: [1, 1],
    run({ root, args: [id = ""] }) {
      const status = groupStatus(root, id);
      for (const analysis of status.analyses) printStep("analysis", { state: analysis.state, reasons: [analysis.vacancy_id, ...analysis.reasons] });
      for (const step of ["requirements", "match", "confirmation", "cv"] as const) printStep(step, status[step]);
      const requirements = readRequirements(root, id);
      if (requirements) printRequirements(requirements);
    },
  }),
  command({
    name: "group:questions",
    usage: "<group-id>",
    summary: "print, as JSON, everything the candidate must still answer about the group and its vacancies",
    count: [1, 1],
    run({ root, args: [id = ""] }) {
      console.log(JSON.stringify(openItems(root, id), null, 2));
    },
  }),
  command({
    name: "group:confirm",
    usage: "<group-id> [<answers.json>] [--rest]",
    summary: "save the candidate's answers about the merge, the match and the gaps; --rest confirms everything else as shown",
    count: [1, 2],
    flags: ["rest"],
    async run({ root, args: [id = "", path], flags }) {
      const rest = flags.has("rest");
      const { items } = confirmGroup(root, id, await readAnswers(path, rest), { rest });
      console.log(`${items.length} answers saved for ${id}`);
    },
  }),
  command({
    name: "requirements:save",
    usage: "<group-id> <draft.json>",
    summary: "check the merge of a group, count and save it",
    count: [2, 2],
    async run({ root, args: [id = "", path = ""] }) {
      printRequirements(saveRequirements(root, id, await readInput(path)));
    },
  }),
  command({
    name: "requirements:refresh",
    usage: "<group-id>",
    summary: "count the saved merge again after a removed vacancy or a corrected analysis",
    count: [1, 1],
    run({ root, args: [id = ""] }) {
      printRequirements(refreshRequirements(root, id));
    },
  }),
  command({
    name: "match:save",
    usage: "<group-id> <draft.json> [--after-answers]",
    summary: "check the match of a group and save it; --after-answers when it ran again with the candidate's answers",
    count: [2, 2],
    flags: ["after-answers"],
    async run({ root, args: [id = "", path = ""], flags }) {
      const { matches } = saveMatch(root, id, await readInput(path), { afterAnswers: flags.has("after-answers") });
      for (const status of ["covered", "partial", "gap"]) {
        console.log(`${status.padEnd(8)}${matches.filter((match) => match.status === status).length}`);
      }
    },
  }),
  command({
    name: "cv:save",
    usage: "<group-id> <draft.json> [--revision]",
    summary: "check the tailored CV of a group and save it; the previous one goes to history/, except with --revision (an edit of the current CV)",
    count: [2, 2],
    flags: ["revision"],
    async run({ root, args: [id = "", path = ""], flags }) {
      saveCv(root, id, await readInput(path), { revision: flags.has("revision") });
      console.log(`CV saved for ${id}`);
    },
  }),
];
