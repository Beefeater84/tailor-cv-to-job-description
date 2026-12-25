// `vacancy:list`: list the saved vacancies.
import { analysisStatus, listVacancies, readAnalysis, readUnlessBroken, readVacancy } from "../storage/index.ts";
import { storageCommand } from "./storage-command.ts";

export const vacancyList = storageCommand({
  name: "vacancy:list",
  usage: "",
  summary: "list the saved vacancies",
  count: [0, 0],
  run({ root }) {
    for (const id of listVacancies(root)) {
      // A broken file must not hide the other vacancies.
      const vacancy = readUnlessBroken(() => readVacancy(root, id));
      const analysis = readUnlessBroken(() => readAnalysis(root, id));
      const title = analysis?.title?.value ?? (vacancy ? (vacancy.title ?? "(no title)") : "(vacancy.json is broken, add the vacancy again)");
      console.log(`${id}  analysis ${analysisStatus(root, id).state}  ${title}  ${vacancy?.source_url ?? ""}`);
    }
  },
});
