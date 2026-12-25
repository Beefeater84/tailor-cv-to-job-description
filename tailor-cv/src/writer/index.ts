// The writer's steps run by the connected agent: prepare a work folder, accept the result; and the one confirmation.
import { stepName } from "../agent-step/index.ts";
import { CV_CHECK, CV_HUMANIZE } from "../validator/steps.ts";
import { ANALYSIS } from "./analysis.ts";
import { CV, CV_REVISION } from "./cv.ts";
import { MATCH } from "./match.ts";
import { REQUIREMENTS } from "./requirements.ts";

export { acceptAnalysis, prepareAnalysis } from "./analysis.ts";
export { acceptRequirements, mergeOneVacancy, prepareRequirements } from "./requirements.ts";
export { acceptMatch, prepareMatch } from "./match.ts";
export { acceptCv, acceptCvRevision, prepareCv } from "./cv.ts";
export type { PrepareCvOptions, RevisedCv } from "./cv.ts";
export { applyRevision, checkFindings } from "./revision.ts";
export type { Finding, Revision } from "./revision.ts";
export { answersTemplate, groupMissingFacts, groupOverview } from "./overview.ts";
export { answerGroup } from "./answers.ts";
export type { GroupAnswers, SavedAnswers } from "./answers.ts";
export { nextStep } from "./next.ts";
export type { NextStep } from "./next.ts";
export { cvCards, phraseLists, renderCard, ruleCards, thresholds, writingRules } from "./cards.ts";
export type { RuleCard, Thresholds } from "./cards.ts";
export { buildInstructions } from "./prompt.ts";
export type { ByCode, Prepared } from "./step.ts";

const STEPS = { [ANALYSIS]: "analysis", [REQUIREMENTS]: "requirements", [MATCH]: "match", [CV]: "cv", [CV_REVISION]: "cv-revision", [CV_CHECK]: "cv-check", [CV_HUMANIZE]: "cv-humanize" } as const;

/** Which step of the writer a work folder was prepared for. */
export async function writerStepOf(dir: string): Promise<(typeof STEPS)[keyof typeof STEPS]> {
  const name = await stepName(dir);
  if (!Object.hasOwn(STEPS, name)) throw new Error(`${dir} is a folder of "${name}", not of a step of the writer`);
  return STEPS[name as keyof typeof STEPS];
}
