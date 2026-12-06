import { ALL_A1_CORE_WORDS } from "@/content/a2";
import { A2_STAGE_CONTENTS } from "@/content/a2";
import {
  buildBStageDefinition,
  validateBStageContent,
  type BStageContent,
  type BStageValidationResult,
} from "@/lib/path/b-builder";
import { registerReviewableStages } from "@/lib/path/content-review";
import type { StageDefinition } from "@/services/learningPath.schemas";
import { stageB101Content } from "./stage-01";
import { stageB102Content } from "./stage-02";
import { stageB103Content } from "./stage-03";
import { stageB104Content } from "./stage-04";
import { stageB105Content } from "./stage-05";
import { stageB106Content } from "./stage-06";
import { stageB107Content } from "./stage-07";
import { stageB108Content } from "./stage-08";

export const B1_STAGE_CONTENTS: readonly BStageContent[] = [
  stageB101Content,
  stageB102Content,
  stageB103Content,
  stageB104Content,
  stageB105Content,
  stageB106Content,
  stageB107Content,
  stageB108Content,
];

registerReviewableStages(B1_STAGE_CONTENTS);

export const ALL_A2_CORE_WORDS: readonly string[] = A2_STAGE_CONTENTS.flatMap((s) =>
  s.coreWords.map((w) => w.word),
);

export const ALL_A1_A2_CORE_WORDS: readonly string[] = [
  ...ALL_A1_CORE_WORDS,
  ...ALL_A2_CORE_WORDS,
];

export function getB1EarlierCoreWords(stageNumber: number): string[] {
  const words: string[] = [...ALL_A1_A2_CORE_WORDS];
  for (const stage of B1_STAGE_CONTENTS) {
    if (stage.stageNumber < stageNumber) {
      for (const cw of stage.coreWords) {
        words.push(cw.word);
      }
    }
  }
  return words;
}

export const B1_STAGES: readonly StageDefinition[] = B1_STAGE_CONTENTS.map((content) =>
  buildBStageDefinition(content, getB1EarlierCoreWords(content.stageNumber)),
);

export function validateAllB1Stages(): Array<{
  id: string;
  stageNumber: number;
  result: BStageValidationResult;
}> {
  return B1_STAGE_CONTENTS.map((content) => ({
    id: content.id,
    stageNumber: content.stageNumber,
    result: validateBStageContent(content, getB1EarlierCoreWords(content.stageNumber)),
  }));
}
