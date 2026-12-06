import { A1_STAGE_CONTENTS } from "@/content/a1";
import {
  buildA2StageDefinition,
  validateA2StageContent,
  type A2StageContent,
  type A2StageValidationResult,
} from "@/lib/path/a2-builder";
import { registerReviewableStages } from "@/lib/path/content-review";
import type { StageDefinition } from "@/services/learningPath.schemas";
import { stageA201Content } from "./stage-01";
import { stageA202Content } from "./stage-02";
import { stageA203Content } from "./stage-03";
import { stageA204Content } from "./stage-04";
import { stageA205Content } from "./stage-05";
import { stageA206Content } from "./stage-06";
import { stageA207Content } from "./stage-07";
import { stageA208Content } from "./stage-08";

export const A2_STAGE_CONTENTS: readonly A2StageContent[] = [
  stageA201Content,
  stageA202Content,
  stageA203Content,
  stageA204Content,
  stageA205Content,
  stageA206Content,
  stageA207Content,
  stageA208Content,
];

// Register A2 stages in the DEV content-review tool without circular A1/A2 imports
registerReviewableStages(A2_STAGE_CONTENTS);

export const ALL_A1_CORE_WORDS: readonly string[] = A1_STAGE_CONTENTS.flatMap((s) =>
  s.coreWords.map((w) => w.word),
);

export function getA2EarlierCoreWords(stageNumber: number): string[] {
  const words: string[] = [...ALL_A1_CORE_WORDS];
  for (const stage of A2_STAGE_CONTENTS) {
    if (stage.stageNumber < stageNumber) {
      for (const cw of stage.coreWords) {
        words.push(cw.word);
      }
    }
  }
  return words;
}

export const A2_STAGES: readonly StageDefinition[] = A2_STAGE_CONTENTS.map((content) =>
  buildA2StageDefinition(content, getA2EarlierCoreWords(content.stageNumber)),
);

export function validateAllA2Stages(): Array<{
  id: string;
  stageNumber: number;
  result: A2StageValidationResult;
}> {
  return A2_STAGE_CONTENTS.map((content) => ({
    id: content.id,
    stageNumber: content.stageNumber,
    result: validateA2StageContent(content, getA2EarlierCoreWords(content.stageNumber)),
  }));
}
