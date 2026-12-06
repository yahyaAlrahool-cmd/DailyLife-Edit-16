import { z } from "zod";
import { checkReadabilityCoverage } from "@/lib/path/readability";
import { A1_FUNCTION_WORDS } from "@/lib/path/stage-builder";
import {
  listeningFinalPayloadSchema,
  listeningGuidedPayloadSchema,
  mcqQuestionSchema,
  shadowingPayloadSchema,
  storySegmentRefSchema,
  type StageDefinition,
  type TapWordEntry,
} from "@/services/learningPath.schemas";

export const storyPipelineSegmentSchema = storySegmentRefSchema.extend({
  lowConfidence: z.boolean().optional(),
});

export const storyPackageSchema = z.object({
  stageId: z.string().min(1).optional(),
  slug: z.string().min(1),
  title: z.string().min(1),
  cefrGuess: z.enum(["pre-A1", "A1", "A2", "B1+"]),
  wordCount: z.number().int().positive(),
  duration_ms: z.number().int().positive(),
  audioUrl: z.string().min(1),
  cover400: z.string().min(1).nullable().default(null),
  cover1200: z.string().min(1).nullable().default(null),
  segments: z.array(storyPipelineSegmentSchema).min(1),
  comprehensionQuestions: z.array(mcqQuestionSchema).min(1).optional(),
  dictationSentences: z.array(z.string().min(1)).optional(),
  shadowingSentences: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        audioRef: z.string().nullable().optional(),
      }),
    )
    .optional(),
  finalSummaryPrompt: z.string().min(1).optional(),
  finalCheckQuestion: mcqQuestionSchema.optional(),
});
export type StoryPackage = z.infer<typeof storyPackageSchema>;

export const storyManifestEntrySchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  stageId: z.string().min(1).optional(),
  cefrGuess: z.enum(["pre-A1", "A1", "A2", "B1+"]),
  wordCount: z.number().int().positive(),
  duration: z.number().positive(),
  audioUrl: z.string().min(1),
  cover400: z.string().min(1).nullable().default(null),
  cover1200: z.string().min(1).nullable().default(null),
  segments: z.array(storyPipelineSegmentSchema).min(1),
});
export type StoryManifestEntry = z.infer<typeof storyManifestEntrySchema>;

export const storyManifestSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string().min(1),
  stories: z.array(storyManifestEntrySchema),
});
export type StoryManifest = z.infer<typeof storyManifestSchema>;

export const A2_EXTRA_FUNCTION_WORDS: readonly string[] = [
  "will",
  "won't",
  "should",
  "must",
  "might",
  "could",
  "than",
  "more",
  "most",
  "better",
  "best",
  "worse",
  "worst",
  "ever",
  "never",
  "already",
  "yet",
  "ago",
  "yesterday",
  "since",
  "until",
  "while",
  "enough",
  "few",
  "little",
  "lot",
  "lots",
  "both",
  "either",
  "neither",
  "something",
  "anything",
  "nothing",
  "everything",
  "someone",
  "anyone",
  "everyone",
  "through",
  "across",
  "along",
  "during",
  "without",
  "above",
  "below",
  "later",
  "soon",
  "often",
  "sometimes",
  "usually",
  "once",
  "twice",
  "really",
  "quite",
  "almost",
];

export type StoryCefrCheckResult = {
  cefrGuess: "pre-A1" | "A1" | "A2" | "B1+";
  a1CoveragePct: number;
  a2CoveragePct: number;
  unknownAfterA2: string[];
};

export function checkStoryCefrLevel(
  storyText: string,
  a1Words: readonly string[],
  a2Words: readonly string[],
  properNouns: readonly string[] = [],
): StoryCefrCheckResult {
  const a1Check = checkReadabilityCoverage({
    text: storyText,
    knownWords: [...A1_FUNCTION_WORDS, ...a1Words],
    stageWords: [],
    properNouns,
    targetMinPct: 95,
    targetMaxPct: 100,
  });

  const a2Check = checkReadabilityCoverage({
    text: storyText,
    knownWords: [...A1_FUNCTION_WORDS, ...A2_EXTRA_FUNCTION_WORDS, ...a1Words, ...a2Words],
    stageWords: [],
    properNouns,
    targetMinPct: 95,
    targetMaxPct: 100,
  });

  let cefrGuess: StoryCefrCheckResult["cefrGuess"] = "B1+";
  if (a1Check.coveragePct >= 95) cefrGuess = "A1";
  else if (a2Check.coveragePct >= 95) cefrGuess = "A2";

  return {
    cefrGuess,
    a1CoveragePct: a1Check.coveragePct,
    a2CoveragePct: a2Check.coveragePct,
    unknownAfterA2: a2Check.unknownWords,
  };
}

export type FallbackListeningContext = {
  comprehensionQuestions: z.infer<typeof listeningGuidedPayloadSchema>["comprehensionQuestions"];
  glossary: readonly TapWordEntry[];
  dictationSentences: readonly string[];
  finalSummaryPrompt: string;
  checkQuestion: z.infer<typeof mcqQuestionSchema>;
};

export function convertStoryToListeningUnitsData(
  rawStory: StoryPackage,
  fallback?: FallbackListeningContext,
) {
  const story = storyPackageSchema.parse(rawStory);
  const cleanSegments = story.segments.map((s) => ({
    id: s.id,
    text: s.text,
    start_ms: s.start_ms,
    end_ms: s.end_ms,
    confidence: s.confidence,
  }));

  const defaultQuestions: z.infer<typeof listeningGuidedPayloadSchema>["comprehensionQuestions"] = [
    {
      id: `${story.slug}-q1`,
      prompt: `What is the main topic of "${story.title}"?`,
      options: [story.title, "A science lab experiment", "Buying an airplane ticket"],
      correctAnswer: story.title,
      explanation: `The story "${story.title}" focuses on this everyday scene.`,
    },
    {
      id: `${story.slug}-q2`,
      prompt: "How many story segments are in this audio?",
      options: [
        `${cleanSegments.length} segments`,
        "Only 1 segment",
        "100 segments",
      ],
      correctAnswer: `${cleanSegments.length} segments`,
      explanation: `This story is aligned into ${cleanSegments.length} timed segments.`,
    },
    {
      id: `${story.slug}-q3`,
      prompt: "How should you use Pass 1 first?",
      options: [
        "Listen without subtitles first",
        "Skip the audio and read fast",
        "Translate every word immediately",
      ],
      correctAnswer: "Listen without subtitles first",
      explanation: "Listening once before reading trains your ear first.",
    },
  ];

  const comprehensionQuestions =
    story.comprehensionQuestions && story.comprehensionQuestions.length >= 3
      ? story.comprehensionQuestions
      : fallback?.comprehensionQuestions ?? defaultQuestions;

  const dictationSentences =
    story.dictationSentences && story.dictationSentences.length > 0
      ? story.dictationSentences
      : fallback?.dictationSentences && fallback.dictationSentences.length > 0
        ? [...fallback.dictationSentences]
        : cleanSegments.slice(0, 2).map((s) => s.text);

  const shadowingSentences = (
    story.shadowingSentences && story.shadowingSentences.length > 0
      ? story.shadowingSentences
      : cleanSegments.slice(0, 4).map((s) => ({
          id: `${story.slug}-sh-${s.id}`,
          text: s.text,
          audioRef: story.audioUrl,
        }))
  ).map((sh) => ({
    id: sh.id,
    text: sh.text,
    audioRef: sh.audioRef ?? story.audioUrl,
  }));

  const checkQuestion =
    story.finalCheckQuestion ??
    fallback?.checkQuestion ?? {
      id: `${story.slug}-final`,
      prompt: `Which statement best fits "${story.title}"?`,
      options: [
        cleanSegments[0]?.text ?? story.title,
        "Nothing happened in the story.",
        "Everyone stayed silent all day.",
      ],
      correctAnswer: cleanSegments[0]?.text ?? story.title,
      explanation: "Listen closely to how the story opens and finishes.",
    };

  const listeningGuided = listeningGuidedPayloadSchema.parse({
    kind: "listening_guided",
    source: "story_segments",
    storyId: story.slug,
    storyTitle: story.title,
    isMockTiming: false,
    audioRef: story.audioUrl,
    segments: cleanSegments,
    comprehensionQuestions,
    glossary: fallback?.glossary ? [...fallback.glossary] : [],
    dictationSentences,
  });

  const shadowing = shadowingPayloadSchema.parse({
    kind: "shadowing",
    storyId: story.slug,
    maxAttempts: 3,
    passThresholdPct: 75,
    sentences: shadowingSentences,
  });

  const listeningFinal = listeningFinalPayloadSchema.parse({
    kind: "listening_final",
    source: "story_segments",
    storyId: story.slug,
    storyTitle: story.title,
    audioRef: story.audioUrl,
    segments: cleanSegments,
    summaryPrompt:
      story.finalSummaryPrompt ??
      fallback?.finalSummaryPrompt ??
      `Listen once more to "${story.title}" and confirm the key idea.`,
    checkQuestion,
  });

  return {
    listeningGuided,
    shadowing,
    listeningFinal,
  };
}

export function applyStoryPackageToStage(
  stage: StageDefinition,
  story: StoryPackage,
): StageDefinition {
  const guidedUnit = stage.units.find((u) => u.payload.kind === "listening_guided");
  const finalUnit = stage.units.find((u) => u.payload.kind === "listening_final");

  const fallback: FallbackListeningContext | undefined =
    guidedUnit?.payload.kind === "listening_guided" &&
    finalUnit?.payload.kind === "listening_final"
      ? {
          comprehensionQuestions: guidedUnit.payload.comprehensionQuestions,
          glossary: guidedUnit.payload.glossary,
          dictationSentences: guidedUnit.payload.dictationSentences,
          finalSummaryPrompt: finalUnit.payload.summaryPrompt,
          checkQuestion: finalUnit.payload.checkQuestion,
        }
      : undefined;

  const converted = convertStoryToListeningUnitsData(story, fallback);

  return {
    ...stage,
    units: stage.units.map((u) => {
      if (u.kind === "listening_guided") {
        return {
          ...u,
          title: `3. Listening: ${story.title}`,
          payload: converted.listeningGuided,
        };
      }
      if (u.kind === "shadowing") {
        return {
          ...u,
          payload: converted.shadowing,
        };
      }
      if (u.kind === "listening_final") {
        return {
          ...u,
          payload: converted.listeningFinal,
        };
      }
      return u;
    }),
  };
}
