// tailor-cv CLI. Run with tsx, e.g. `npm run cv:read -- <url-or-path>`.
import { UsageError } from "./commands/command.ts";
import type { Command } from "./commands/command.ts";
import { cvPdfAccept } from "./commands/cv-pdf-accept.ts";
import { cvPdfPrepare } from "./commands/cv-pdf-prepare.ts";
import { cvRead } from "./commands/cv-read.ts";
import { vacancyAdd } from "./commands/vacancy-add.ts";
import { vacancyList } from "./commands/vacancy-list.ts";
import { vacancyAnswer } from "./commands/vacancy-answer.ts";
import { analysisSave } from "./commands/analysis-save.ts";
import { groupCreate } from "./commands/group-create.ts";
import { groupRename } from "./commands/group-rename.ts";
import { groupDelete } from "./commands/group-delete.ts";
import { groupAdd } from "./commands/group-add.ts";
import { groupRemove } from "./commands/group-remove.ts";
import { groupList } from "./commands/group-list.ts";
import { groupStatusCommand } from "./commands/group-status.ts";
import { groupQuestions } from "./commands/group-questions.ts";
import { groupConfirm } from "./commands/group-confirm.ts";
import { groupAsked } from "./commands/group-asked.ts";
import { stepInputsCommand } from "./commands/step-inputs.ts";
import { requirementsSave } from "./commands/requirements-save.ts";
import { requirementsRefresh } from "./commands/requirements-refresh.ts";
import { matchSave } from "./commands/match-save.ts";
import { cvSave } from "./commands/cv-save.ts";
import { analysisPrepare } from "./commands/analysis-prepare.ts";
import { requirementsPrepare } from "./commands/requirements-prepare.ts";
import { matchPrepare } from "./commands/match-prepare.ts";
import { cvPrepare } from "./commands/cv-prepare.ts";
import { cvCheck } from "./commands/cv-check.ts";
import { cvHumanize } from "./commands/cv-humanize.ts";
import { cvReport } from "./commands/cv-report.ts";
import { stepAccept } from "./commands/step-accept.ts";
import { groupOverviewCommand } from "./commands/group-overview.ts";
import { groupAnswer } from "./commands/group-answer.ts";
import { profileUpdate } from "./commands/profile-update.ts";
import { profileHistory } from "./commands/profile-history.ts";
import { ui } from "./commands/ui.ts";
import { profileRestore } from "./commands/profile-restore.ts";

const COMMANDS: Command[] = [
  cvRead,
  cvPdfPrepare,
  cvPdfAccept,
  vacancyAdd,
  vacancyList,
  vacancyAnswer,
  analysisSave,
  groupCreate,
  groupRename,
  groupDelete,
  groupAdd,
  groupRemove,
  groupList,
  groupStatusCommand,
  groupQuestions,
  groupConfirm,
  groupAsked,
  stepInputsCommand,
  requirementsSave,
  requirementsRefresh,
  matchSave,
  cvSave,
  analysisPrepare,
  requirementsPrepare,
  matchPrepare,
  cvPrepare,
  cvCheck,
  cvHumanize,
  cvReport,
  stepAccept,
  groupOverviewCommand,
  groupAnswer,
  profileUpdate,
  profileHistory,
  profileRestore,
  ui,
];

const USAGE = `Usage:\n${COMMANDS.map(({ name, usage, summary }) => `  cli.ts ${name} ${usage}\n      ${summary}`).join("\n")}`;

async function main([name, ...args]: string[]): Promise<number> {
  if (name === undefined || name === "--help" || name === "-h") {
    console.log(USAGE);
    return name === undefined ? 2 : 0;
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (!command) {
    console.error(`Unknown command: ${name}\n${USAGE}`);
    return 2;
  }
  try {
    return await command.run(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\nUsage: cli.ts ${command.name} ${command.usage}`);
    return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
