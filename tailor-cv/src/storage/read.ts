// Reads the files of `data/`. A missing file is null; a file that breaks its contract is an error.
// Reading is the consumer side of ADR 8: any 1.x is accepted and unknown keys are ignored.
import { join } from "node:path";
import {
  validateAnalysis,
  validateConfirmation,
  validateCv,
  validateGroup,
  validateMatch,
  validateProfile,
  validateReport,
  validateRequirements,
  validateVacancy,
} from "../contract/index.ts";
import type {
  CandidateProfile,
  CvReport,
  GroupConfirmation,
  GroupMatch,
  GroupRequirements,
  TailoredCv,
  Vacancy,
  VacancyAnalysis,
  VacancyGroup,
} from "../contract/index.ts";
import { StorageError, groupDir, profilePath, readJson, vacancyDir } from "./files.ts";

export function readProfile(root: string): CandidateProfile | null {
  return readJson(profilePath(root), validateProfile);
}

export function readVacancy(root: string, vacancyId: string): Vacancy | null {
  return readJson(join(vacancyDir(root, vacancyId), "vacancy.json"), validateVacancy.consumer);
}

export function readAnalysis(root: string, vacancyId: string): VacancyAnalysis | null {
  return readJson(join(vacancyDir(root, vacancyId), "analysis.json"), validateAnalysis.consumer);
}

export function readGroup(root: string, groupId: string): VacancyGroup | null {
  return readJson(join(groupDir(root, groupId), "group.json"), validateGroup.consumer);
}

export function readRequirements(root: string, groupId: string): GroupRequirements | null {
  return readJson(join(groupDir(root, groupId), "requirements.json"), validateRequirements.consumer);
}

export function readMatch(root: string, groupId: string): GroupMatch | null {
  return readJson(join(groupDir(root, groupId), "match.json"), validateMatch.consumer);
}

export function readConfirmation(root: string, groupId: string): GroupConfirmation | null {
  return readJson(join(groupDir(root, groupId), "confirmation.json"), validateConfirmation.consumer);
}

export function readCv(root: string, groupId: string): TailoredCv | null {
  return readJson(join(groupDir(root, groupId), "cv.json"), validateCv.consumer);
}

export function readReport(root: string, groupId: string): CvReport | null {
  return readJson(join(groupDir(root, groupId), "report.json"), validateReport.consumer);
}

export function requireVacancy(root: string, vacancyId: string): Vacancy {
  const vacancy = readVacancy(root, vacancyId);
  if (!vacancy) throw new StorageError("not_found", `Vacancy not found: ${vacancyId}`);
  return vacancy;
}

export function requireGroup(root: string, groupId: string): VacancyGroup {
  const group = readGroup(root, groupId);
  if (!group) throw new StorageError("not_found", `Group not found: ${groupId}`);
  return group;
}
