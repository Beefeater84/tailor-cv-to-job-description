// `step:inputs`: print the inputs of a step with their hashes, to give back with --inputs when its result is saved.
import { stepInputs } from "../storage/index.ts";
import type { Step } from "../storage/index.ts";
import { UsageError } from "./command.ts";
import { storageCommand } from "./storage-command.ts";

const STEPS: Step[] = ["analysis", "requirements", "match", "cv"];

export const stepInputsCommand = storageCommand({
  name: "step:inputs",
  usage: "<analysis|requirements|match|cv> <vacancy-id|group-id>",
  summary: "print the inputs of a step with their hashes, to give back with --inputs when its result is saved",
  count: [2, 2],
  run({ root, args: [name = "", id = ""] }) {
    const step = STEPS.find((known) => known === name);
    if (!step) throw new UsageError(`Unknown step: ${name}`);
    console.log(JSON.stringify(stepInputs(root, step, id), null, 2));
  },
});
