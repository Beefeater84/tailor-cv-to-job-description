// `vacancy:list`: list the saved vacancies.
import { analysisStatus, listVacancies, readAnalysis, readVacancy } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const vacancyList = storageCommand({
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
});
