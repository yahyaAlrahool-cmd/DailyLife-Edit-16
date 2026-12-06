import {
  storyPackageSchema,
  type StoryPackage,
} from "@/lib/path/stories-pipeline";
import fixtureStoryRaw from "./fixture-story.json";

export const FIXTURE_STORY_PACKAGE: StoryPackage = storyPackageSchema.parse(fixtureStoryRaw);

const storyModules = import.meta.glob<unknown>("/public/stories/*.json", {
  eager: true,
  import: "default",
});

export function getRegisteredStoriesByStage(
  extraPackages: readonly StoryPackage[] = [],
): ReadonlyMap<string, StoryPackage> {
  const byStage = new Map<string, StoryPackage>();

  for (const raw of Object.values(storyModules)) {
    const parsed = storyPackageSchema.safeParse(raw);
    if (parsed.success && parsed.data.stageId) {
      byStage.set(parsed.data.stageId, parsed.data);
    }
  }

  for (const pkg of extraPackages) {
    const parsed = storyPackageSchema.safeParse(pkg);
    if (parsed.success && parsed.data.stageId) {
      byStage.set(parsed.data.stageId, parsed.data);
    }
  }

  return byStage;
}
