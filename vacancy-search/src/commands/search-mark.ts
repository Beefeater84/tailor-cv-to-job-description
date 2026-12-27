// `search:mark`: hide found vacancies, mark one as taken, or make them new again.
import { openGroup } from "../run/index.ts";
import { setMark, storeTogether } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import type { Command } from "./command.ts";
import { markOf } from "./search-found.ts";

export const searchMark: Command = {
  name: "search:mark",
  usage: "<group-id> <new|hidden|taken> <found-vacancy-id>... [--vacancy <vacancy-id>]",
  summary: "change the mark of found vacancies; taken needs the id the vacancy has in the group",
  count: [3, Infinity],
  options: ["vacancy"],
  run({ root, store, args: [groupId = "", markText = "", ...foundIds], options, host }) {
    const mark = markOf(markText);
    const [vacancyId, ...more] = options.vacancy!;
    if (mark === "taken" ? vacancyId === undefined || more.length > 0 || foundIds.length > 1 : vacancyId !== undefined) {
      throw new UsageError("--vacancy belongs to the mark taken, which is set for one found vacancy at a time");
    }
    const group = openGroup(store, root, groupId);
    // The group itself says what is in it; the mark only points there.
    if (mark === "taken" && !group.vacancyIds.includes(vacancyId!)) throw new Error(`The vacancy "${vacancyId}" is not in the group "${groupId}". Add it first: npm run vacancy:add in tailor-cv/`);
    storeTogether(store, () => {
      for (const id of foundIds) setMark(store, groupId, mark === "taken" ? { found_vacancy_id: id, mark, vacancy_id: vacancyId! } : { found_vacancy_id: id, mark, vacancy_id: null });
    });
    host.out(`${foundIds.length} marked as ${mark}`);
    return 0;
  },
};
