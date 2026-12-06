import type { StageDefinition } from "../../../src/services/learningPath.schemas";
import type { StageSpec } from "../index.d.mts";

export const CANONICAL_STAGE_UNIT_ORDER: ReadonlyArray<{
  kind: string;
  file: string;
  unitIdSuffix: string;
  skillFocus: string;
  titlePrefix: string;
  estimatedMin: number;
}>;

export function convertStageFilesToStageDefinition(input: {
  spec: StageSpec;
  unitFiles: unknown[];
  includeDrafts?: boolean;
}): {
  stageDefinition: StageDefinition | null;
  skipped: Array<{ unitId: string; reason: string }>;
};

export function buildStageSeedSql(input: {
  spec: StageSpec;
  unitFiles: unknown[];
  dryRun?: boolean;
}): string;
