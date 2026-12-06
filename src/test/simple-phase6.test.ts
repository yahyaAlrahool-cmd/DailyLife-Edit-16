import { describe, expect, it } from "vitest";
import { MOCK_CATALOG } from "@/content/simple/mock/data";
import { splitStoryIntoParts } from "@/lib/simple/story-splitter";
import { filterCatalogItems } from "@/components/simple/LibraryPage";

describe("Phase 6: Long-story splitting and Library filtering", () => {
  it("splits long text at paragraph/sentence boundaries with <= 15 sentences per part and full coverage", () => {
    const paragraph1 = Array.from({ length: 10 }, (_, i) => `Sentence A${i + 1}.`).join(" ");
    const paragraph2 = Array.from({ length: 10 }, (_, i) => `Sentence B${i + 1}.`).join(" ");
    const paragraph3 = Array.from({ length: 8 }, (_, i) => `Sentence C${i + 1}.`).join(" ");
    const full = `${paragraph1}\n\n${paragraph2}\n\n${paragraph3}`;

    const parts = splitStoryIntoParts(full, 15);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    for (const part of parts) {
      expect(part.sentences.length).toBeLessThanOrEqual(15);
      expect(part.sentences.length).toBeGreaterThan(0);
    }

    const rejoined = parts.flatMap((p) => p.sentences);
    expect(rejoined).toHaveLength(28);
    expect(rejoined[0]).toBe("Sentence A1.");
    expect(rejoined.at(-1)).toBe("Sentence C8.");
  });

  it("isolates type==='other' items strictly under Other tab", () => {
    const allFiltered = filterCatalogItems(MOCK_CATALOG, "All");
    expect(allFiltered.some((i) => i.type === "other")).toBe(false);

    const otherFiltered = filterCatalogItems(MOCK_CATALOG, "other");
    expect(otherFiltered.length).toBeGreaterThan(0);
    expect(otherFiltered.every((i) => i.type === "other")).toBe(true);
  });
});
