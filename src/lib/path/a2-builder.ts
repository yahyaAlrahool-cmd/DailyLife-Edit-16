import { z } from "zod";
import { checkReadabilityCoverage, lemmatizeToken } from "@/lib/path/readability";
import {
  A1_FUNCTION_WORDS,
  a1CoreWordSchema,
  a1StageTestPartSchema,
  countWordsInSentence,
  splitIntoSentences,
  type A1CoreWord,
} from "@/lib/path/stage-builder";
import { A2_EXTRA_FUNCTION_WORDS } from "@/lib/path/stories-pipeline";
import {
  buildDerivedWord,
  decomposeWord,
  PHASE_1_AFFIXES,
  type AffixToken,
} from "@/lib/path/word-family";
import {
  boardCardSchema,
  blockItemSchema,
  mcqQuestionSchema,
  stageDefinitionSchema,
  storySegmentRefSchema,
  type StageDefinition,
  type StageUnit,
  type TapWordEntry,
} from "@/services/learningPath.schemas";

export const A2_FUNCTION_WORDS: readonly string[] = [
  ...A1_FUNCTION_WORDS,
  ...A2_EXTRA_FUNCTION_WORDS,
];

export const a2WordFamilyItemSchema = z.object({
  baseWord: z.string().min(1),
  affix: z.enum(["-able", "-er", "-ful", "-less"]),
  derivedWord: z.string().min(1),
  partOfSpeech: z.string().min(1),
  example: z.string().min(1),
});

export const a2WordFamilySectionSchema = z.object({
  affixes: z.tuple([
    z.literal("-able"),
    z.literal("-er"),
    z.literal("-ful"),
    z.literal("-less"),
  ]),
  approvedDictionary: z.array(z.string().min(1)).min(8),
  items: z.array(a2WordFamilyItemSchema).min(6),
});

export const a2StageContentSchema = z.object({
  id: z.string().regex(/^A2-[1-8]$/),
  stageNumber: z.number().int().min(1).max(8),
  title: z.string().min(1),
  theme: z.string().min(1),
  description: z.string().min(1),
  reviewStatus: z.literal("draft"),
  arabicHint: z.null(),
  timingSource: z.literal("mock-timings until stories pipeline"),
  grammar: z.object({
    topic: z.string().min(1),
    unitTitle: z.string().min(1),
    boardCards: z.array(boardCardSchema).min(6).max(8),
    quizItems: z.array(mcqQuestionSchema).length(6),
  }),
  coreWords: z.array(a1CoreWordSchema).min(16).max(18),
  story: z.object({
    storyId: z.string().min(1),
    storyTitle: z.string().min(1),
    segments: z.array(storySegmentRefSchema).min(8),
    comprehensionQuestions: z.array(mcqQuestionSchema).length(3),
    dictationSentences: z.array(z.string().min(1)).min(2),
    shadowingSentences: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z.string().min(1),
        }),
      )
      .min(3),
    finalSummaryPrompt: z.string().min(1),
    finalCheckQuestion: mcqQuestionSchema,
  }),
  blocks: z.array(blockItemSchema).length(6),
  reading: z.object({
    title: z.string().min(1),
    text: z.string().min(1),
    properNouns: z.array(z.string().min(1)),
    comprehensionQuestions: z.array(mcqQuestionSchema).min(2),
  }),
  writing: z.object({
    prompt: z.string().min(1),
    minWords: z.number().int().min(15).max(45),
    rubric: z.array(z.string().min(1)).min(3),
    modelAnswer: z.string().min(1),
    targetBlocks: z.array(z.string().min(1)).min(2),
    arabicHint: z.null(),
  }),
  wordFamily: a2WordFamilySectionSchema.optional(),
  stageTest: z.object({
    reading: a1StageTestPartSchema,
    listening: a1StageTestPartSchema,
    grammar_vocab: a1StageTestPartSchema,
    writing: a1StageTestPartSchema,
    speaking: a1StageTestPartSchema,
  }),
});

export type A2StageContent = z.infer<typeof a2StageContentSchema>;

const CONTRACTION_EXTRA: Record<string, readonly string[]> = {
  "i'm": ["i", "am"],
  "you're": ["you", "are"],
  "he's": ["he", "is"],
  "she's": ["she", "is"],
  "it's": ["it", "is"],
  "we're": ["we", "are"],
  "they're": ["they", "are"],
  "isn't": ["is", "not"],
  "aren't": ["are", "not"],
  "wasn't": ["was", "not"],
  "weren't": ["were", "not"],
  "don't": ["do", "not"],
  "doesn't": ["does", "not"],
  "didn't": ["did", "not"],
  "can't": ["can", "not"],
  "won't": ["will", "not"],
  "shouldn't": ["should", "not"],
  "mustn't": ["must", "not"],
  "haven't": ["have", "not"],
  "hasn't": ["has", "not"],
  "i'd": ["i", "would"],
  "i'll": ["i", "will"],
  "we'll": ["we", "will"],
  "i've": ["i", "have"],
  "we've": ["we", "have"],
  "let's": ["let", "us"],
  "what's": ["what", "is"],
  "where's": ["where", "is"],
  "that's": ["that", "is"],
  "there's": ["there", "is"],
};

function expandWords(raw: string): string[] {
  const parts = raw
    .replace(/[“”"]/g, " ")
    .replace(/[’]/g, "'")
    .split(/\s+/)
    .map((t) => t.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, "").toLowerCase())
    .filter(Boolean);

  const out: string[] = [];
  for (const part of parts) {
    if (/^\d+$/.test(part)) continue;
    const expanded = CONTRACTION_EXTRA[part];
    if (expanded) {
      out.push(...expanded);
    } else if (part.includes("-")) {
      out.push(...part.split("-").filter(Boolean));
    } else {
      out.push(part);
    }
  }
  return out;
}

function buildLemmaSet(words: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const entry of words) {
    for (const token of expandWords(entry)) {
      set.add(token);
      set.add(lemmatizeToken(token));
    }
  }
  return set;
}

function isTokenInSet(token: string, set: ReadonlySet<string>): boolean {
  const clean = token.toLowerCase();
  if (set.has(clean)) return true;
  const lemma = lemmatizeToken(clean);
  if (set.has(lemma)) return true;
  if (clean.endsWith("ing") && set.has(`${clean.slice(0, -3)}e`)) return true;
  if (clean.endsWith("ed") && set.has(clean.slice(0, -1))) return true;
  if (clean.endsWith("er") && set.has(clean.slice(0, -2))) return true;
  if (clean.endsWith("est") && set.has(clean.slice(0, -3))) return true;
  return false;
}

function buildTapGlossary(coreWords: readonly A1CoreWord[]): TapWordEntry[] {
  return coreWords.map((w) => ({
    word: w.word,
    normalized: w.word.toLowerCase(),
    englishDefinition: w.definition,
    synonyms: [...w.synonyms],
    arabicHint: null,
    sentence: w.exampleSentences[0] ?? w.word,
    wordAudioRef: null,
    sentenceAudioRef: null,
  }));
}

export function buildA2StageDefinition(
  rawContent: A2StageContent,
  earlierStageCoreWords: readonly string[] = [],
): StageDefinition {
  const content = a2StageContentSchema.parse(rawContent);
  const slug = content.id.toLowerCase();
  const stageWordTokens = content.coreWords.flatMap((w) => expandWords(w.word));

  const readability = checkReadabilityCoverage({
    text: content.reading.text,
    knownWords: [...A2_FUNCTION_WORDS, ...earlierStageCoreWords],
    stageWords: stageWordTokens,
    properNouns: content.reading.properNouns,
    targetMinPct: 95,
    targetMaxPct: 98,
  });

  const glossary = buildTapGlossary(content.coreWords);
  const u1Id = `${slug}-u1-grammar`;
  const u2Id = `${slug}-u2-words`;
  const u3Id = `${slug}-u3-listening-guided`;
  const u4Id = `${slug}-u4-shadowing`;
  const u5Id = `${slug}-u5-listening-final`;
  const u6Id = `${slug}-u6-blocks`;
  const u7Id = `${slug}-u7-reading`;
  const u8Id = `${slug}-u8-writing`;
  const u9WfId = `${slug}-u9-word-family`;
  const t1Id = `${slug}-t1-reading`;
  const t2Id = `${slug}-t2-listening`;
  const t3Id = `${slug}-t3-grammar-vocab`;
  const t4Id = `${slug}-t4-writing`;
  const t5Id = `${slug}-t5-speaking`;

  const hasWordFamily = Boolean(content.wordFamily);
  const testPrereqId = hasWordFamily ? u9WfId : u8Id;

  const units: StageUnit[] = [
    {
      id: u1Id,
      stageId: content.id,
      orderIndex: 0,
      prerequisiteUnitIds: [],
      kind: "grammar_rule",
      priorityBucket: "core_stage",
      skillFocus: "grammar",
      title: `1. Grammar & Whiteboard: ${content.grammar.unitTitle}`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "grammar_rule",
        grammarTopic: content.grammar.topic,
        boardCards: content.grammar.boardCards,
        quizItems: content.grammar.quizItems,
      },
    },
    {
      id: u2Id,
      stageId: content.id,
      orderIndex: 1,
      prerequisiteUnitIds: [u1Id],
      kind: "personal_words",
      priorityBucket: "core_stage",
      skillFocus: "vocabulary",
      title: `2. Core Words (${content.coreWords.length} words · pick up to 3)`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "personal_words",
        maxWords: 3,
        coreStageWords: content.coreWords.map((w) => ({
          id: w.id,
          word: w.word,
          partOfSpeech: w.partOfSpeech,
          definition: w.definition,
          synonyms: [...w.synonyms],
          arabicHint: null,
          exampleSentences: [...w.exampleSentences],
          audioRef: null,
          practiceSteps: ["listen", "spell", "speak", "sentences", "test"] as const,
        })),
      },
    },
    {
      id: u3Id,
      stageId: content.id,
      orderIndex: 2,
      prerequisiteUnitIds: [u2Id],
      kind: "listening_guided",
      priorityBucket: "core_stage",
      skillFocus: "listening",
      title: `3. Listening: ${content.story.storyTitle}`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "listening_guided",
        source: "story_segments",
        storyId: content.story.storyId,
        storyTitle: content.story.storyTitle,
        isMockTiming: true,
        audioRef: null,
        segments: content.story.segments,
        comprehensionQuestions: content.story.comprehensionQuestions,
        glossary,
        dictationSentences: content.story.dictationSentences,
      },
    },
    {
      id: u4Id,
      stageId: content.id,
      orderIndex: 3,
      prerequisiteUnitIds: [u3Id],
      kind: "shadowing",
      priorityBucket: "core_stage",
      skillFocus: "speaking",
      title: `4. Shadowing: ${content.story.storyTitle}`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "shadowing",
        storyId: content.story.storyId,
        maxAttempts: 3,
        passThresholdPct: 75,
        sentences: content.story.shadowingSentences.map((s) => ({
          id: s.id,
          text: s.text,
          audioRef: null,
        })),
      },
    },
    {
      id: u5Id,
      stageId: content.id,
      orderIndex: 4,
      prerequisiteUnitIds: [u4Id],
      kind: "listening_final",
      priorityBucket: "core_stage",
      skillFocus: "listening",
      title: `5. Final Listen: ${content.story.storyTitle}`,
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "listening_final",
        source: "story_segments",
        storyId: content.story.storyId,
        storyTitle: content.story.storyTitle,
        audioRef: null,
        segments: content.story.segments,
        summaryPrompt: content.story.finalSummaryPrompt,
        checkQuestion: content.story.finalCheckQuestion,
      },
    },
    {
      id: u6Id,
      stageId: content.id,
      orderIndex: 5,
      prerequisiteUnitIds: [u5Id],
      kind: "blocks",
      priorityBucket: "core_stage",
      skillFocus: "grammar",
      title: `6. Sentence Blocks (${content.blocks.length} patterns)`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "blocks",
        blocks: content.blocks,
        drillLevels: ["order_template", "fill_with_my_words", "free_sentence"] as const,
      },
    },
    {
      id: u7Id,
      stageId: content.id,
      orderIndex: 6,
      prerequisiteUnitIds: [u6Id],
      kind: "reading",
      priorityBucket: "core_stage",
      skillFocus: "reading",
      title: `7. Reading: ${content.reading.title}`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "reading",
        title: content.reading.title,
        text: content.reading.text,
        tokens: content.reading.text.split(/\s+/).filter(Boolean),
        coverageMetadata: {
          targetMinPct: 95,
          targetMaxPct: 98,
          verifiedPct: readability.coveragePct,
          unknownWords: readability.unknownWords,
        },
        glossary,
        comprehensionQuestions: content.reading.comprehensionQuestions,
      },
    },
    {
      id: u8Id,
      stageId: content.id,
      orderIndex: 7,
      prerequisiteUnitIds: [u7Id],
      kind: "writing",
      priorityBucket: "core_stage",
      skillFocus: "writing",
      title: `8. Writing: ${content.title}`,
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "writing",
        prompt: content.writing.prompt,
        minWords: content.writing.minWords,
        rubric: content.writing.rubric,
        modelAnswer: content.writing.modelAnswer,
        targetBlocks: content.writing.targetBlocks,
        arabicHint: null,
      },
    },
  ];

  if (content.wordFamily) {
    units.push({
      id: u9WfId,
      stageId: content.id,
      orderIndex: 8,
      prerequisiteUnitIds: [u8Id],
      kind: "word_family",
      priorityBucket: "core_stage",
      skillFocus: "vocabulary",
      title: "8b. Word Families: -able, -er, -ful, -less",
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "word_family",
        availableFromLevel: "A2",
        affixes: [...content.wordFamily.affixes],
        items: content.wordFamily.items.map((it) => ({
          baseWord: it.baseWord,
          affix: it.affix,
          derivedWord: it.derivedWord,
          partOfSpeech: it.partOfSpeech,
          example: it.example,
        })),
      },
    });
  }

  const baseIdx = units.length;
  units.push(
    {
      id: t1Id,
      stageId: content.id,
      orderIndex: baseIdx,
      prerequisiteUnitIds: [testPrereqId],
      kind: "stage_test_reading",
      priorityBucket: "core_stage",
      skillFocus: "reading",
      title: "9a. Stage Test: Reading",
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "stage_test_reading",
        skillPart: "reading",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: content.stageTest.reading.passageOrStimulus,
        questions: content.stageTest.reading.setA,
        retakeQuestions: content.stageTest.reading.setB,
      },
    },
    {
      id: t2Id,
      stageId: content.id,
      orderIndex: baseIdx + 1,
      prerequisiteUnitIds: [t1Id],
      kind: "stage_test_listening",
      priorityBucket: "core_stage",
      skillFocus: "listening",
      title: "9b. Stage Test: Listening",
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "stage_test_listening",
        skillPart: "listening",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: content.stageTest.listening.passageOrStimulus,
        questions: content.stageTest.listening.setA,
        retakeQuestions: content.stageTest.listening.setB,
      },
    },
    {
      id: t3Id,
      stageId: content.id,
      orderIndex: baseIdx + 2,
      prerequisiteUnitIds: [t2Id],
      kind: "stage_test_grammar_vocab",
      priorityBucket: "core_stage",
      skillFocus: "grammar",
      title: "9c. Stage Test: Grammar & Vocab",
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "stage_test_grammar_vocab",
        skillPart: "grammar_vocab",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: content.stageTest.grammar_vocab.passageOrStimulus,
        questions: content.stageTest.grammar_vocab.setA,
        retakeQuestions: content.stageTest.grammar_vocab.setB,
      },
    },
    {
      id: t4Id,
      stageId: content.id,
      orderIndex: baseIdx + 3,
      prerequisiteUnitIds: [t3Id],
      kind: "stage_test_writing",
      priorityBucket: "core_stage",
      skillFocus: "writing",
      title: "9d. Stage Test: Writing",
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "stage_test_writing",
        skillPart: "writing",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: content.stageTest.writing.passageOrStimulus,
        rubricPrompt: content.stageTest.writing.rubricPrompt,
        minWords: content.stageTest.writing.minWords ?? 18,
        questions: content.stageTest.writing.setA,
        retakeQuestions: content.stageTest.writing.setB,
      },
    },
    {
      id: t5Id,
      stageId: content.id,
      orderIndex: baseIdx + 4,
      prerequisiteUnitIds: [t4Id],
      kind: "stage_test_speaking",
      priorityBucket: "core_stage",
      skillFocus: "speaking",
      title: "9e. Stage Test: Speaking",
      estimatedMin: 5,
      completed: false,
      payload: {
        kind: "stage_test_speaking",
        skillPart: "speaking",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: content.stageTest.speaking.passageOrStimulus,
        rubricPrompt: content.stageTest.speaking.rubricPrompt,
        minWords: content.stageTest.speaking.minWords ?? 10,
        questions: content.stageTest.speaking.setA,
        retakeQuestions: content.stageTest.speaking.setB,
      },
    },
  );

  return stageDefinitionSchema.parse({
    id: content.id,
    level: "A2",
    stageNumber: content.stageNumber,
    title: `${content.id} · ${content.title}`,
    description: content.description,
    wordFamilyEnabled: hasWordFamily,
    units,
  });
}

export type A2StageValidationResult = {
  ok: boolean;
  errors: string[];
  readingCoveragePct: number;
  unknownReadingWords: string[];
  storyWordCount: number;
  readingWordCount: number;
  readingWordsReused: string[];
  blockWordsReused: string[];
  earlierWordCount: number;
  stage: StageDefinition | null;
};

/**
 * Uses the exact same strict validation standards as A1, never relaxed:
 * - Reading coverage >= 95% against A1 + A2 words so far + closed-class function words
 * - >= 20% cumulative reuse of earlier-stage core words in reading & blocks
 * - All block slot words allowed
 * - All sentences <= 12 words
 * - No duplicate question IDs, prompts, or options; correctAnswer in options
 * - All arabicHint === null
 * - For A2-6: wordFamily items verified against approved dictionary via word-family engine
 */
export function validateA2StageContent(
  rawContent: A2StageContent,
  earlierStageCoreWords: readonly string[] = [],
): A2StageValidationResult {
  const errors: string[] = [];
  const parsed = a2StageContentSchema.safeParse(rawContent);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      readingCoveragePct: 0,
      unknownReadingWords: [],
      storyWordCount: 0,
      readingWordCount: 0,
      readingWordsReused: [],
      blockWordsReused: [],
      earlierWordCount: earlierStageCoreWords.length,
      stage: null,
    };
  }

  const content = parsed.data;
  const stage = buildA2StageDefinition(content, earlierStageCoreWords);

  // Stage 6 must enable wordFamily
  if (content.stageNumber === 6 && !content.wordFamily) {
    errors.push("A2-6 must include the wordFamily unit (-able, -er, -ful, -less)");
  }
  if (content.wordFamily) {
    const dict = new Set(content.wordFamily.approvedDictionary.map((w) => w.toLowerCase()));
    for (const item of content.wordFamily.items) {
      const built = buildDerivedWord(item.baseWord, item.affix as AffixToken, dict);
      if (!built.accepted || built.derivedWord !== item.derivedWord.toLowerCase()) {
        errors.push(
          `wordFamily item "${item.baseWord} + ${item.affix} -> ${item.derivedWord}" failed approved dictionary build`,
        );
      }
      const decomposed = decomposeWord(item.derivedWord, dict, PHASE_1_AFFIXES);
      if (!decomposed.accepted) {
        errors.push(`wordFamily derivedWord "${item.derivedWord}" failed decomposeWord check`);
      }
      for (const s of splitIntoSentences(item.example)) {
        const wc = countWordsInSentence(s);
        if (wc > 12) errors.push(`Word-family example > 12 words (${wc}): "${s}"`);
      }
    }
  }

  for (const card of content.grammar.boardCards) {
    if ((card.kind === "explanation" || card.kind === "sound_word") && card.arabicHint !== null) {
      errors.push(`Board card ${card.id} has non-null arabicHint`);
    }
  }
  for (const blk of content.blocks) {
    if (blk.arabicHint !== null) {
      errors.push(`Block ${blk.id} has non-null arabicHint`);
    }
  }

  let prevEnd = -1;
  for (const seg of content.story.segments) {
    if (seg.start_ms < prevEnd || seg.end_ms <= seg.start_ms) {
      errors.push(`Invalid mock timing on segment ${seg.id}`);
    }
    prevEnd = seg.end_ms;
  }

  const storyText = content.story.segments.map((s) => s.text).join(" ");
  const storyWordCount = countWordsInSentence(storyText);
  if (storyWordCount < 90 || storyWordCount > 155) {
    errors.push(`Story word count ${storyWordCount} outside target range (90-155)`);
  }

  const readingWordCount = countWordsInSentence(content.reading.text);
  if (readingWordCount < 85 || readingWordCount > 135) {
    errors.push(`Reading word count ${readingWordCount} outside target range (85-135)`);
  }

  const stageWordTokens = content.coreWords.flatMap((w) => expandWords(w.word));
  const readability = checkReadabilityCoverage({
    text: content.reading.text,
    knownWords: [...A2_FUNCTION_WORDS, ...earlierStageCoreWords],
    stageWords: stageWordTokens,
    properNouns: content.reading.properNouns,
    targetMinPct: 95,
    targetMaxPct: 98,
  });
  if (readability.coveragePct < 95) {
    errors.push(
      `Reading coverage ${readability.coveragePct}% is below 95% (unknown: ${readability.unknownWords.join(", ")})`,
    );
  }

  const allowedSet = buildLemmaSet([
    ...A2_FUNCTION_WORDS,
    ...earlierStageCoreWords,
    ...content.coreWords.map((w) => w.word),
  ]);
  for (const blk of content.blocks) {
    for (const slot of blk.slots) {
      for (const option of slot.allowedWords) {
        const tokens = expandWords(option);
        for (const tok of tokens) {
          if (!isTokenInSet(tok, allowedSet)) {
            errors.push(
              `Block ${blk.id} slot "${slot.slotName}" word "${tok}" in "${option}" is not in allowed words`,
            );
          }
        }
      }
    }
  }

  const distinctEarlier = [...new Set(earlierStageCoreWords.map((w) => w.toLowerCase()))];
  const readingTokenSet = buildLemmaSet([content.reading.text]);
  const blockTextCombined = content.blocks
    .flatMap((b) => [b.frame, b.exampleSentence, ...b.slots.flatMap((s) => s.allowedWords)])
    .join(" ");
  const blockTokenSet = buildLemmaSet([blockTextCombined]);

  const readingWordsReused = distinctEarlier.filter((ew) => {
    const parts = expandWords(ew);
    return parts.length > 0 && parts.every((p) => isTokenInSet(p, readingTokenSet));
  });
  const blockWordsReused = distinctEarlier.filter((ew) => {
    const parts = expandWords(ew);
    return parts.length > 0 && parts.every((p) => isTokenInSet(p, blockTokenSet));
  });

  if (distinctEarlier.length > 0) {
    const minNeeded = Math.ceil(distinctEarlier.length * 0.2);
    if (readingWordsReused.length < minNeeded) {
      errors.push(
        `Reading reuses ${readingWordsReused.length}/${distinctEarlier.length} earlier words (need >= ${minNeeded} = 20%)`,
      );
    }
    if (blockWordsReused.length < minNeeded) {
      errors.push(
        `Blocks reuse ${blockWordsReused.length}/${distinctEarlier.length} earlier words (need >= ${minNeeded} = 20%)`,
      );
    }
  }

  const sentenceSources: Array<{ label: string; text: string }> = [];
  for (const cw of content.coreWords) {
    for (const ex of cw.exampleSentences) {
      sentenceSources.push({ label: `word:${cw.word}`, text: ex });
    }
  }
  for (const card of content.grammar.boardCards) {
    if (card.kind === "explanation") {
      for (const ex of card.examples) {
        sentenceSources.push({ label: `board:${card.id}`, text: ex.en });
      }
    } else if (card.kind === "sound_word") {
      sentenceSources.push({ label: `board:${card.id}`, text: card.sentence });
    }
  }
  for (const seg of content.story.segments) {
    sentenceSources.push({ label: `story:${seg.id}`, text: seg.text });
  }
  for (const d of content.story.dictationSentences) {
    sentenceSources.push({ label: "dictation", text: d });
  }
  for (const sh of content.story.shadowingSentences) {
    sentenceSources.push({ label: `shadow:${sh.id}`, text: sh.text });
  }
  for (const blk of content.blocks) {
    sentenceSources.push({ label: `block:${blk.id}`, text: blk.exampleSentence });
  }
  sentenceSources.push({ label: "reading", text: content.reading.text });
  sentenceSources.push({ label: "writing.modelAnswer", text: content.writing.modelAnswer });
  sentenceSources.push({
    label: "test.reading.passage",
    text: content.stageTest.reading.passageOrStimulus,
  });
  sentenceSources.push({
    label: "test.listening.stimulus",
    text: content.stageTest.listening.passageOrStimulus,
  });

  const allQuestions = [
    ...content.grammar.quizItems.map((q) => ({ area: "grammar", q })),
    ...content.story.comprehensionQuestions.map((q) => ({ area: "listening_guided", q })),
    { area: "listening_final", q: content.story.finalCheckQuestion },
    ...content.reading.comprehensionQuestions.map((q) => ({ area: "reading", q })),
    ...content.stageTest.reading.setA.map((q) => ({ area: "test_reading_A", q })),
    ...content.stageTest.reading.setB.map((q) => ({ area: "test_reading_B", q })),
    ...content.stageTest.listening.setA.map((q) => ({ area: "test_listening_A", q })),
    ...content.stageTest.listening.setB.map((q) => ({ area: "test_listening_B", q })),
    ...content.stageTest.grammar_vocab.setA.map((q) => ({ area: "test_grammar_A", q })),
    ...content.stageTest.grammar_vocab.setB.map((q) => ({ area: "test_grammar_B", q })),
    ...content.stageTest.writing.setA.map((q) => ({ area: "test_writing_A", q })),
    ...content.stageTest.writing.setB.map((q) => ({ area: "test_writing_B", q })),
    ...content.stageTest.speaking.setA.map((q) => ({ area: "test_speaking_A", q })),
    ...content.stageTest.speaking.setB.map((q) => ({ area: "test_speaking_B", q })),
  ];

  for (const { area, q } of allQuestions) {
    sentenceSources.push({ label: `${area}:${q.id}`, text: q.prompt });
  }

  for (const src of sentenceSources) {
    for (const sentence of splitIntoSentences(src.text)) {
      const wc = countWordsInSentence(sentence);
      if (wc > 12) {
        errors.push(`Sentence > 12 words (${wc}) in ${src.label}: "${sentence}"`);
      }
    }
  }

  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  for (const { area, q } of allQuestions) {
    if (seenIds.has(q.id)) {
      errors.push(`Duplicate question id "${q.id}" in ${area}`);
    }
    seenIds.add(q.id);

    const normPrompt = q.prompt.trim().toLowerCase().replace(/\s+/g, " ");
    if (seenPrompts.has(normPrompt)) {
      errors.push(`Duplicate question prompt "${q.prompt}" in ${area}`);
    }
    seenPrompts.add(normPrompt);

    const optSet = new Set(q.options.map((o) => o.trim()));
    if (optSet.size !== q.options.length) {
      errors.push(`Duplicate options in question ${q.id} (${area})`);
    }
    if (!q.options.includes(q.correctAnswer)) {
      errors.push(`correctAnswer "${q.correctAnswer}" missing from options in ${q.id} (${area})`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    readingCoveragePct: readability.coveragePct,
    unknownReadingWords: readability.unknownWords,
    storyWordCount,
    readingWordCount,
    readingWordsReused,
    blockWordsReused,
    earlierWordCount: distinctEarlier.length,
    stage,
  };
}
