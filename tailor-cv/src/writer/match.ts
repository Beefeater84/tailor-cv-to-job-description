// Step 3, per group: the merged requirements and the whole profile -> match.json.
import { DRAFT_SCHEMAS, matchDraft } from "../contract/index.ts";
import type { CandidateProfile, GroupMatch, GroupRequirements, MatchDraft } from "../contract/index.ts";
import { computeFacts } from "../profile/computed.ts";
import { wholeProfile } from "../profile/view.ts";
import type { SkillNotes } from "../profile/view.ts";
import {
  StorageError,
  currentInputs,
  groupStatus,
  inputChanges,
  matchChanges,
  openItems,
  profileDir,
  questionsInEffect,
  readConfirmation,
  readMatch,
  readProfile,
  readProfileLog,
  readRequirements,
  readUnlessBroken,
  saveMatch,
  stepInputs,
} from "../storage/index.ts";
import { thresholds } from "./cards.ts";
import { buildInstructions } from "./prompt.ts";
import { acceptWriterStep, jsonInput, prepareWriterStep, writerStep } from "./step.ts";
import type { ByCode, PrepareOptions, Prepared, WriterMeta } from "./step.ts";

export const MATCH = "writer-match";

const step = (instructions?: string) => writerStep<WriterMeta, MatchDraft>("match", DRAFT_SCHEMAS.match, instructions);

/** Whether the next match is the one rerun that needs no second confirmation: all is answered and the group is the same. */
export function isRerun(root: string, groupId: string): boolean {
  const confirmation = readUnlessBroken(() => readConfirmation(root, groupId));
  return Boolean(confirmation?.rerun_allowed) && inputChanges(confirmation?.inputs ?? [], currentInputs(root, "confirmation", groupId)).length === 0;
}

/** What the source CV said about skills that were edited in the chat since: the first logged origin has it. */
export function skillNotes(root: string): SkillNotes {
  const notes: SkillNotes = new Map();
  for (const { change, before } of readProfileLog(profileDir(root))) {
    const quote = (before?.origin as { quote?: string | null } | undefined)?.quote;
    if (change.op === "set" && change.unit.startsWith("skill-") && quote && !notes.has(change.unit)) notes.set(change.unit, quote);
  }
  return notes;
}

/** The values code computes from the profile, for a prompt. */
export const facts = (profile: CandidateProfile, now = new Date()) => computeFacts(profile, { now, gapMonths: thresholds().career_gap_months });

/** `again`: ask a model although the match is current. */
export async function prepareMatch(
  root: string,
  groupId: string,
  { again = false, ...options }: PrepareOptions & { again?: boolean } = {},
): Promise<Prepared | ByCode> {
  const { requirements: merge } = groupStatus(root, groupId);
  if (merge.state !== "current") throw new StorageError("not_ready", `requirements.json is ${merge.state}: run requirements:prepare first`);
  const inputs = stepInputs(root, "match", groupId);
  const requirements = readRequirements(root, groupId) as GroupRequirements;
  const profile = readProfile(root) as CandidateProfile;
  const previous = readUnlessBroken(() => readMatch(root, groupId));
  const open = previous ? (openItems(root, groupId).group ?? []) : [];
  const corrected = open.some(({ reason }) => reason === "correction");

  if (!again && !corrected && previous && inputChanges(previous.inputs, inputs).length === 0) {
    // The same requirements and the same facts give the same match; only the confirmation has to reach the new counts.
    if (isRerun(root, groupId) && open.length > 0) {
      saveMatch(root, groupId, matchDraft(previous), { ...options, usage: previous.usage, afterAnswers: true, expectedInputs: inputs });
      return { state: "done", how: "the requirements and the facts are the same, so the match stays; the confirmation now covers the new counts", changes: [] };
    }
    return { state: "done", how: "the match is current", changes: [] };
  }

  const confirmation = readUnlessBroken(() => readConfirmation(root, groupId));
  const corrections = new Map(
    (confirmation?.items ?? []).filter(({ decision, via }) => decision === "corrected" && via === "candidate").map(({ item, answer }) => [item, answer]),
  );
  // The contacts prove nothing about a requirement, so their questions stay out like the block itself (ADR 58).
  const asked = questionsInEffect(root, confirmation?.profile_questions ?? []).filter(({ unit }) => unit !== "contacts");
  const parts = [
    ...(previous ? ["previous"] : []),
    ...(corrected ? ["corrections"] : []),
    ...(asked.length > 0 ? ["skipped"] : []),
  ];
  const says = (id: string): object => (corrections.has(`requirements/${id}`) ? { candidate_says: corrections.get(`requirements/${id}`) } : {});
  return prepareWriterStep(root, step(buildInstructions("match", parts)), {
    ...options,
    meta: { id: groupId, inputs },
    inputs: [
      jsonInput("requirements.json", "the requirements of the group with how many vacancies ask for each.", {
        target_title: requirements.target_title,
        seniority: requirements.seniority,
        problems: requirements.problems?.map(({ text }) => text) ?? null,
        requirements: requirements.requirements.map(({ id, text, kind, priority, vacancy_count }) => ({
          id,
          text,
          kind,
          priority,
          asked_by: `${vacancy_count} of ${requirements.vacancy_count}`,
        })),
      }),
      jsonInput("profile.json", "the candidate's profile.", { ...wholeProfile(profile, skillNotes(root)), computed: facts(profile, options.now) }),
      ...(previous
        ? [
            jsonInput("previous.json", "the match made before.", {
              matches: previous.matches
                .filter(({ requirement_id }) => requirements.requirements.some(({ id }) => id === requirement_id))
                .map((match) => ({ ...match, ...says(match.requirement_id) })),
            }),
          ]
        : []),
      ...(asked.length > 0
        ? [
            jsonInput(
              "asked.json",
              "what the candidate has been asked.",
              asked.map(({ requirement_id, question, decision, answer }) => ({ requirement_id, question, decision, answer })),
            ),
          ]
        : []),
    ],
  });
}

/** After the candidate's answers the confirmation is carried over to what changed; `changes` is what to tell them. */
export async function acceptMatch(root: string, dir: string): Promise<{ file: GroupMatch; changes: string[]; rerun: boolean }> {
  const { meta, output, save } = await acceptWriterStep(step(), dir);
  const previous = readUnlessBroken(() => readMatch(root, meta.id));
  const rerun = isRerun(root, meta.id);
  const file = saveMatch(root, meta.id, output, { ...save, afterAnswers: rerun });
  return { file, changes: matchChanges(previous, file, readRequirements(root, meta.id) as GroupRequirements), rerun };
}
