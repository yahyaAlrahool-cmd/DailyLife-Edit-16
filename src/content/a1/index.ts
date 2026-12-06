import {
  buildA1StageDefinition,
  validateA1StageContent,
  type A1StageContent,
  type StageValidationResult,
} from "@/lib/path/stage-builder";
import type { StageDefinition } from "@/services/learningPath.schemas";
import { stage01Content } from "./stage-01";
import { stage02Content } from "./stage-02";
import { stage03Content } from "./stage-03";
import { stage04Content } from "./stage-04";
import { stage05Content } from "./stage-05";
import { stage06Content } from "./stage-06";
import { stage07Content } from "./stage-07";
import { stage08Content } from "./stage-08";

export const A1_STAGE_CONTENTS: readonly A1StageContent[] = [
  stage01Content,
  stage02Content,
  stage03Content,
  stage04Content,
  stage05Content,
  stage06Content,
  stage07Content,
  stage08Content,
];

export function getA1EarlierCoreWords(stageNumber: number): string[] {
  const words: string[] = [];
  for (const stage of A1_STAGE_CONTENTS) {
    if (stage.stageNumber < stageNumber) {
      for (const cw of stage.coreWords) {
        words.push(cw.word);
      }
    }
  }
  return words;
}

export const A1_STAGES: readonly StageDefinition[] = A1_STAGE_CONTENTS.map((content) =>
  buildA1StageDefinition(content, getA1EarlierCoreWords(content.stageNumber)),
);

export function validateAllA1Stages(): Array<{
  id: string;
  stageNumber: number;
  result: StageValidationResult;
}> {
  return A1_STAGE_CONTENTS.map((content) => ({
    id: content.id,
    stageNumber: content.stageNumber,
    result: validateA1StageContent(content, getA1EarlierCoreWords(content.stageNumber)),
  }));
}
