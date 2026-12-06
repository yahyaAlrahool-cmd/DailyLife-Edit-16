import { ALL_A1_A2_CORE_WORDS, B1_STAGE_CONTENTS } from "@/content/b1";
import {
  buildBStageDefinition,
  validateBStageContent,
  type BStageContent,
  type BStageValidationResult,
} from "@/lib/path/b-builder";
import { registerReviewableStages } from "@/lib/path/content-review";
import type { StageDefinition } from "@/services/learningPath.schemas";
import { stageB201Content } from "./stage-01";
import { stageB202Content } from "./stage-02";
import { stageB203Content } from "./stage-03";
import { stageB204Content } from "./stage-04";
import { stageB205Content } from "./stage-05";
import { stageB206Content } from "./stage-06";
import { stageB207Content } from "./stage-07";
import { stageB208Content } from "./stage-08";

export const B2_STAGE_CONTENTS: readonly BStageContent[] = [
  stageB201Content,
  stageB202Content,
  stageB203Content,
  stageB204Content,
  stageB205Content,
  stageB206Content,
  stageB207Content,
  stageB208Content,
];

registerReviewableStages(B2_STAGE_CONTENTS);

export const ALL_B1_CORE_WORDS: readonly string[] = B1_STAGE_CONTENTS.flatMap((s) =>
  s.coreWords.map((w) => w.word),
);

export const ALL_A1_TO_B1_CORE_WORDS: readonly string[] = [
  ...ALL_A1_A2_CORE_WORDS,
  ...ALL_B1_CORE_WORDS,
];

export function getB2EarlierCoreWords(stageNumber: number): string[] {
  const words: string[] = [...ALL_A1_TO_B1_CORE_WORDS];
  for (const stage of B2_STAGE_CONTENTS) {
    if (stage.stageNumber < stageNumber) {
      for (const cw of stage.coreWords) {
        words.push(cw.word);
      }
    }
  }
  return words;
}

export const B2_STAGES: readonly StageDefinition[] = B2_STAGE_CONTENTS.map((content) =>
  buildBStageDefinition(content, getB2EarlierCoreWords(content.stageNumber)),
);

export function validateAllB2Stages(): Array<{
  id: string;
  stageNumber: number;
  result: BStageValidationResult;
}> {
  return B2_STAGE_CONTENTS.map((content) => ({
    id: content.id,
    stageNumber: content.stageNumber,
    result: validateBStageContent(content, getB2EarlierCoreWords(content.stageNumber)),
  }));
}
