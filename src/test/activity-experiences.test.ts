import { describe, expect, it } from "vitest";
import { countWords, formatClock, uniqueWordCount, usedTargets } from "@/lib/text-stats";
import { appendTranscript, classifyRecognitionError, isRestartStorm } from "@/lib/speech";
import { buildSpeakingPrompt, buildWritingPrompt } from "@/lib/activity-prompts";

describe("word counting", () => {
  it("counts words across extra spaces and ignores empty text", () => {
    expect(countWords("  hello   big world ")).toBe(3);
    expect(countWords("   ")).toBe(0);
  });
  it("counts unique words ignoring case and punctuation", () => {
    expect(uniqueWordCount("The cat, the CAT. Dog!")).toBe(3);
  });
  it("formats the clock", () => {
    expect(formatClock(125)).toBe("02:05");
    expect(formatClock(-4)).toBe("00:00");
  });
  it("detects suggested words that the learner used (whole words only)", () => {
    expect(
      [
        ...usedTargets("I usually grab a coffee and Catch up with friends.", [
          "grab",
          "catch up",
          "plan",
          "coffee",
        ]),
      ].sort(),
    ).toEqual(["catch up", "coffee", "grab"]);
    expect(usedTargets("grabbed it", ["grab"]).size).toBe(0);
  });
});

describe("speech recognition errors", () => {
  it("treats permission and microphone failures as fatal and keeps listening through network hiccups", () => {
    expect(classifyRecognitionError("not-allowed")).toMatchObject({
      kind: "permission",
      fatal: true,
    });
    expect(classifyRecognitionError("service-not-allowed").kind).toBe("permission");
    expect(classifyRecognitionError("audio-capture").kind).toBe("no-microphone");
    expect(classifyRecognitionError("network")).toMatchObject({ kind: "network", fatal: false });
    expect(classifyRecognitionError("network").message).toMatch(/keep listening/i);
  });
  it("keeps listening through silence and aborts", () => {
    expect(classifyRecognitionError("no-speech").fatal).toBe(false);
    expect(classifyRecognitionError("aborted")).toMatchObject({ fatal: false, message: "" });
  });
  it("treats unknown errors as fatal", () => {
    expect(classifyRecognitionError("weird").kind).toBe("unknown");
  });
  it("joins interrupted fragments without losing words", () => {
    expect(appendTranscript("hello  there", " how are you ")).toBe("hello there how are you");
    expect(appendTranscript("", "   ")).toBe("");
  });
  it("detects a restart storm", () => {
    expect(isRestartStorm([9000, 9100, 9200, 9300, 9400, 9500, 9600], 10000)).toBe(true);
    expect(isRestartStorm([1000, 2000, 3000], 10000)).toBe(false);
  });
});

describe("speaking and writing suggestions", () => {
  const src = {
    listeningTopic: "Daily life",
    readingTitle: "A morning at the café",
    words: ["grab", "plan", "grab"],
    phrases: ["catch up with friends"],
    seed: "step-1",
  };
  it("uses today’s content and de-duplicates words", () => {
    const p = buildSpeakingPrompt(src);
    expect(p.useWords).toEqual(["grab", "plan"]);
    expect(p.basedOn).toContain("Listening: Daily life");
  });
  it("is stable for the same step", () => {
    expect(buildSpeakingPrompt(src).text).toBe(buildSpeakingPrompt(src).text);
    expect(buildWritingPrompt(src).text).toBe(buildWritingPrompt(src).text);
  });
  it("falls back to a general idea when there is no content, without inventing sources", () => {
    const p = buildWritingPrompt({});
    expect(p.text.length).toBeGreaterThan(5);
    expect(p.basedOn).toEqual([]);
  });
});
