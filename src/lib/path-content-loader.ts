import { stageDefinitionSchema, type StageDefinition } from "@/services/learningPath.schemas";

const generatedModules = import.meta.glob<unknown>("/src/content/generated/*.json", {
  eager: true,
  import: "default",
});

/**
 * Validates and converts an approved stage JSON artifact into a typed StageDefinition
 * matching src/lib/path-mock.ts without altering any UI or engine code.
 */
export function parseApprovedStageDefinition(raw: unknown): StageDefinition | null {
  const parsed = stageDefinitionSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function getApprovedGeneratedStages(): Map<string, StageDefinition> {
  const byId = new Map<string, StageDefinition>();
  for (const raw of Object.values(generatedModules)) {
    const valid = parseApprovedStageDefinition(raw);
    if (valid) {
      byId.set(valid.id, valid);
    }
  }
  return byId;
}
