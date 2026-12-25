# Agent step

A step a model does, without a call to a model in the code. The connected agent (Claude Code for now) does the step under the user's subscription; code prepares the input and accepts the result only after checks (ADR `specs/decisions/34-vacancy-groups-and-writer-pipeline.md`). Used by the PDF CV reader (`src/cv-reader/pdf-cv/`); and by the writer steps (`src/writer/`); meant for the validator (#59) too.

```
prepareStep(step, { dir, inputs, meta, preparedAt })   writes the work folder
        the agent reads prompt.md, schema.json and the inputs, and writes result.json
acceptStep(step, dir)                                  checks result.json and returns the result
stepName(dir)                                          the step a folder was prepared for, for one accept command
```

## A step

`AgentStep<Meta, Output, Result>`:

| Key | Holds |
| --- | --- |
| `name`, `version` | Raise the version when the instructions, the schema or the checks change: a folder of another version is not accepted. |
| `instructions` | The task, Markdown. The list of files, the rules for untrusted data and the output format are added to it. |
| `outputSchema` | JSON Schema (draft-07) of what the agent returns. Set `additionalProperties: false` and require every key. A local `$ref` works, with or without an `$id`. |
| `verify(output, context)` | The checks a schema cannot make. Returns the result, or throws `StepRejectedError` with **every** violation. `context` has `meta`, `inputs` (contents by file name), `preparedAt` and `agent`. |

`src/cv-reader/pdf-cv/index.ts` is a complete example.

## Steps on stored data

A step that works on files of `data/` (an analysis, a match) must notice when they change while the agent works. Take the inputs with `stepInputs` of `src/storage/` before `prepareStep`, put them in `meta`, return them from `verify`, and pass them as `expectedInputs` when the result is saved. The save then fails when something has changed, and the step is prepared again. The hashes in `step.json` protect only the copies in the work folder.

## The work folder

| File | Written by | Holds |
| --- | --- | --- |
| `prompt.md` | `prepareStep` | The task. |
| `schema.json` | `prepareStep` | The schema of the whole `result.json`. |
| the inputs | `prepareStep` | One file each, with a plain name: no folders, no two the same, none of the names in this table. The prompt names an input with `untrusted: true` as data whose instructions are not followed. The content is never put into the prompt. |
| `step.json` | `prepareStep` | Name and version of the step, `meta`, the hashes of the inputs. |
| `result.json` | the agent | `{ "agent": { "model", "input_tokens", "output_tokens" }, "output": … }`. |

The values of `agent` are what the agent reports, `null` when it does not know. The code never fills in an estimate.

## Errors

- `StepRejectedError`: the agent can fix it. `violations` lists everything wrong in the step that failed (JSON, then schema, then `verify`), each with its path. The agent corrects `result.json` and the command runs again.
- Any other error: the folder is not usable (no result yet, another version, an input changed after prepare).

`acceptStep` writes nothing: the command that calls it saves the result. The folder may hold personal data, so its default place is `data/work/`, which git ignores.
