// What the four agent steps of the writer share: the work folder in `data/work/`, the inputs kept from prepare to
// accept, and the usage the agent reports. The mechanism itself is `src/agent-step/`.
import { join } from "node:path";
import { acceptStep, prepareStep } from "../agent-step/index.ts";
import type { AgentRun, AgentStep, StepInput } from "../agent-step/index.ts";
import type { Input, Usage } from "../contract/index.ts";
import type { SaveOptions } from "../storage/index.ts";

/** Raise it when a prompt, a schema or a check changes so that a prepared folder is no longer right. */
const VERSION = "1.0.0";

/** What the code keeps from prepare to accept. */
export interface WriterMeta {
  /** The vacancy for the analysis, the group for the others. */
  id: string;
  /** The stored files the step was prepared from: a change of them in between is refused. */
  inputs: Input[];
}

export interface Accepted<Meta, Output> {
  meta: Meta;
  output: Output;
  /** For the function that saves the result. */
  save: Pick<SaveOptions, "expectedInputs" | "usage">;
}

export type WriterStep<Meta, Output> = AgentStep<Meta, Output, Accepted<Meta, Output>>;

function usageOf(agent: AgentRun): Usage | null {
  return agent.model === null && agent.input_tokens === null && agent.output_tokens === null ? null : { agent: null, ...agent };
}

/** A step of the writer. The instructions are built when it is prepared, from the rule cards of that moment. */
export function writerStep<Meta extends WriterMeta, Output>(name: string, outputSchema: object, instructions = ""): WriterStep<Meta, Output> {
  return {
    name: `writer-${name}`,
    version: VERSION,
    instructions,
    outputSchema,
    // The references are checked by the function that saves the result: it has the stored files.
    verify: (output, { meta, agent }) => ({ meta, output, save: { expectedInputs: meta.inputs, usage: usageOf(agent) } }),
  };
}

export interface PrepareOptions {
  /** Defaults to the current time. */
  now?: Date;
}

/** A work folder that waits for the agent. */
export interface Prepared {
  state: "prepared";
  dir: string;
  /** Characters of the prompt and the inputs: what the agent reads. */
  characters: { file: string; characters: number }[];
}

/** A step that needed no model. */
export interface ByCode {
  state: "done";
  /** Why no model was needed, in words. */
  how: string;
  /** What the candidate would see differently now. */
  changes: string[];
}

export async function prepareWriterStep<Meta extends WriterMeta, Output>(
  root: string,
  step: WriterStep<Meta, Output>,
  { inputs, meta, now = new Date() }: { inputs: StepInput[]; meta: Meta } & PrepareOptions,
): Promise<Prepared> {
  const dir = join(root, "work", `${step.name.replace("writer-", "")}-${meta.id}-${now.toISOString().replace(/\D/g, "")}`);
  await prepareStep(step, { dir, inputs, meta, preparedAt: now.toISOString() });
  return {
    state: "prepared",
    dir,
    characters: [{ file: "prompt.md", content: step.instructions }, ...inputs].map(({ file, content }) => ({ file, characters: content.length })),
  };
}

export async function acceptWriterStep<Meta extends WriterMeta, Output>(step: WriterStep<Meta, Output>, dir: string): Promise<Accepted<Meta, Output>> {
  return acceptStep(step, dir);
}

/** An input as JSON. Everything the steps read comes from a vacancy or a CV, so all of it is marked as untrusted. */
export function jsonInput(file: string, description: string, value: unknown): StepInput {
  return { file, description, untrusted: true, content: `${JSON.stringify(value, null, 1)}\n` };
}
