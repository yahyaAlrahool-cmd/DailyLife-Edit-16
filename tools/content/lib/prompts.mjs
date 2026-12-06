import { Type } from "@google/genai";

function baseSystemInstruction(spec) {
  const approvedList = [
    ...spec.knownBaseWords,
    ...spec.coreWords.map((w) => w.word),
    ...(spec.approvedExtraWords ?? []),
  ];
  return [
    `You are authoring original CEFR ${spec.level} English learning materials for Arabic-speaking adult beginners.`,
    `Stage: ${spec.stageId} — ${spec.title}. Goal: ${spec.goal}`,
    `Grammar focus: ${spec.grammarTopic}`,
    `Story setting: ${spec.storyTheme}`,
    `Allowed proper nouns: ${(spec.properNouns ?? []).join(", ") || "Sami, Nadia"}.`,
    `CRITICAL RULES:`,
    `1) Write 100% ORIGINAL sentences and stories. Never copy Oxford Classic Tales or any copyrighted textbook.`,
    `2) Keep sentences short and clear for CEFR ${spec.level} (strictly under 15 words per sentence).`,
    `3) Use ONLY words from this approved vocabulary whenever possible: ${approvedList.join(", ")}.`,
    `4) Do NOT include Arabic text or translations anywhere unless explicitly provided in the stage spec.`,
    `5) Return valid JSON matching the requested schema only.`,
  ].join("\n");
}

const mcqSchema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    prompt: { type: Type.STRING },
    options: { type: Type.ARRAY, items: { type: Type.STRING } },
    correctAnswer: { type: Type.STRING },
    explanation: { type: Type.STRING },
  },
  required: ["id", "prompt", "options", "correctAnswer", "explanation"],
};

export function buildUnitPromptAndSchema(unitKind, spec, context = {}) {
  const systemInstruction = baseSystemInstruction(spec);
  const coreWordNames = spec.coreWords.map((w) => `${w.word} (${w.partOfSpeech})`).join(", ");
  const blockFrames = spec.blocks.map((b) => `${b.id}: ${b.frame}`).join("\n");

  switch (unitKind) {
    case "grammar_rule":
      return {
        systemInstruction,
        prompt: [
          `Generate a grammar_rule unit for topic "${spec.grammarTopic}".`,
          `Return 4 boardCards: 1 explanation card (id "wb-1"), 1 comparison card (id "wb-2"), 1 sound_word card (id "wb-3" using one core word from [${coreWordNames}]), and 1 exercise card (id "wb-4").`,
          `Also return 3 multiple-choice quizItems (ids "gq-1", "gq-2", "gq-3"), each with 3 distinct options and correctAnswer matching one option verbatim.`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            grammarTopic: { type: Type.STRING },
            explanationCard: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                ruleSummary: { type: Type.STRING },
                examples: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      highlight: { type: Type.STRING },
                      note: { type: Type.STRING },
                    },
                    required: ["en"],
                  },
                },
              },
              required: ["id", "title", "ruleSummary", "examples"],
            },
            comparisonCard: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                leftLabel: { type: Type.STRING },
                rightLabel: { type: Type.STRING },
                rows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      left: { type: Type.STRING },
                      right: { type: Type.STRING },
                      difference: { type: Type.STRING },
                    },
                    required: ["left", "right", "difference"],
                  },
                },
              },
              required: ["id", "title", "leftLabel", "rightLabel", "rows"],
            },
            soundWordCard: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                word: { type: Type.STRING },
                ipa: { type: Type.STRING },
                englishDefinition: { type: Type.STRING },
                synonyms: { type: Type.ARRAY, items: { type: Type.STRING } },
                sentence: { type: Type.STRING },
              },
              required: ["id", "word", "englishDefinition", "synonyms", "sentence"],
            },
            exerciseCard: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                prompt: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctAnswer: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
              required: ["id", "prompt", "options", "correctAnswer", "explanation"],
            },
            quizItems: { type: Type.ARRAY, items: mcqSchema },
          },
          required: [
            "grammarTopic",
            "explanationCard",
            "comparisonCard",
            "soundWordCard",
            "exerciseCard",
            "quizItems",
          ],
        },
      };

    case "personal_words":
      return {
        systemInstruction,
        prompt: [
          `Generate learner support entries for EVERY ONE of these ${spec.coreWords.length} core words:`,
          spec.coreWords
            .map((w) => `- id: "${w.id}", word: "${w.word}", partOfSpeech: "${w.partOfSpeech}"`)
            .join("\n"),
          `For each word, provide: simple English definition (CEFR A1), 1-2 simple synonyms, and 2-3 short original example sentences (max 12 words each, using only approved words).`,
          `Do not skip any word and keep the exact id and word spelling.`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  word: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  synonyms: { type: Type.ARRAY, items: { type: Type.STRING } },
                  exampleSentences: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  "id",
                  "word",
                  "partOfSpeech",
                  "definition",
                  "synonyms",
                  "exampleSentences",
                ],
              },
            },
          },
          required: ["items"],
        },
      };

    case "listening_guided":
      return {
        systemInstruction,
        prompt: [
          `Create an original 6-sentence A1 listening story about: ${spec.storyTheme}`,
          `Include several of these core words: ${coreWordNames}.`,
          `Also provide 3-4 comprehension questions (ids "lq-1", "lq-2", "lq-3") with 3 distinct options each, and 2 short dictationSentences copied verbatim from the story.`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            storyTitle: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ["id", "text"],
              },
            },
            comprehensionQuestions: { type: Type.ARRAY, items: mcqSchema },
            dictationSentences: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ["storyTitle", "segments", "comprehensionQuestions", "dictationSentences"],
        },
      };

    case "shadowing": {
      const segmentList = (context.storySegments ?? []).slice(0, 3);
      return {
        systemInstruction,
        prompt: [
          `Select or adapt 3 short clear shadowing sentences (max 12 words each) directly matching the stage story theme (${spec.storyTheme}):`,
          segmentList.length
            ? `Base sentences:\n${segmentList.map((s) => `- ${s.id}: ${s.text}`).join("\n")}`
            : `Write 3 short natural A1 sentences using: ${coreWordNames}.`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sentences: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ["id", "text"],
              },
            },
          },
          required: ["sentences"],
        },
      };
    }

    case "listening_final":
      return {
        systemInstruction,
        prompt: [
          `Write a short summaryPrompt encouraging the learner to listen smoothly without subtitles to "${context.storyTitle ?? spec.storyTheme}", plus 1 final checkQuestion (id "lf-1", 3 options) checking main-idea comprehension.`,
          context.storyText ? `Story text:\n${context.storyText}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summaryPrompt: { type: Type.STRING },
            checkQuestion: mcqSchema,
          },
          required: ["summaryPrompt", "checkQuestion"],
        },
      };

    case "blocks":
      return {
        systemInstruction,
        prompt: [
          `Build complete block drill entries for ALL ${spec.blocks.length} frames below (keep exact id and frame):`,
          blockFrames,
          `For each block return: exampleSentence (max 12 words), templateTokens (exact word tokens of exampleSentence), and slots (matching bracket placeholders in frame, with 3-4 allowedWords each using approved A1 words).`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            blocks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  frame: { type: Type.STRING },
                  exampleSentence: { type: Type.STRING },
                  templateTokens: { type: Type.ARRAY, items: { type: Type.STRING } },
                  slots: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        slotName: { type: Type.STRING },
                        allowedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ["slotName", "allowedWords"],
                    },
                  },
                },
                required: ["id", "frame", "exampleSentence", "templateTokens", "slots"],
              },
            },
          },
          required: ["blocks"],
        },
      };

    case "reading": {
      const knownAndCore = [...spec.knownBaseWords, ...spec.coreWords.map((w) => w.word)];
      const stretchPool = (spec.approvedExtraWords ?? []).slice(0, 30);
      const retryNote = context.previousAttemptFeedback
        ? `\nPREVIOUS ATTEMPT FAILED READABILITY CHECK:\n${context.previousAttemptFeedback}\nAdjust the text carefully so that 95% to 98% of words come from Known+Core words, and ONLY 2-4 tokens (about 3% of the 75-95 word passage) come from the Approved Stretch list.`
        : "";
      return {
        systemInstruction,
        prompt: [
          `Write an original A1 reading passage (75-95 words, 7-9 short sentences under 14 words each) about: ${spec.storyTheme}`,
          `COVERAGE TARGET: Exactly 95% to 98% of tokens MUST come from Known+Core words:`,
          knownAndCore.join(", "),
          `Include 2 or 3 gentle new stretch tokens chosen ONLY from this Approved Stretch list (so total coverage lands between 95.0% and 98.0%):`,
          stretchPool.join(", "),
          `Also provide 2 comprehensionQuestions (ids "rq-1", "rq-2") with 3 distinct options each.${retryNote}`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            text: { type: Type.STRING },
            comprehensionQuestions: { type: Type.ARRAY, items: mcqSchema },
          },
          required: ["title", "text", "comprehensionQuestions"],
        },
      };
    }

    case "writing":
      return {
        systemInstruction,
        prompt: [
          `Create an A1 writing unit using blocks (${spec.blocks.map((b) => b.frame).join(", ")}) and core words (${coreWordNames}).`,
          `Provide: prompt (clear instructions asking for 2-3 short sentences), minWords (15), 3 short rubric bullets, modelAnswer (18-26 words across 3 sentences), and targetBlocks (short lead-in strings like "Can I have", "I'm looking for", "I'd like", "I want to").`,
        ].join("\n"),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            prompt: { type: Type.STRING },
            minWords: { type: Type.INTEGER },
            rubric: { type: Type.ARRAY, items: { type: Type.STRING } },
            modelAnswer: { type: Type.STRING },
            targetBlocks: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ["prompt", "minWords", "rubric", "modelAnswer", "targetBlocks"],
        },
      };

    case "stage_test_reading":
      return {
        systemInstruction,
        prompt: `Create the Reading part of the ${spec.stageId} stage test: a short original 35-55 word passage using stage vocabulary, 2 primary MCQs ("str-1", "str-2"), and 2 distinct retakeQuestions ("str-r1", "str-r2").`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passageOrStimulus: { type: Type.STRING },
            questions: { type: Type.ARRAY, items: mcqSchema },
            retakeQuestions: { type: Type.ARRAY, items: mcqSchema },
          },
          required: ["passageOrStimulus", "questions", "retakeQuestions"],
        },
      };

    case "stage_test_listening":
      return {
        systemInstruction,
        prompt: `Create the Listening part of the ${spec.stageId} stage test: a 1-2 sentence spoken shop/market request stimulus (under 18 words), 2 primary MCQs ("stl-1", "stl-2"), and 2 distinct retakeQuestions ("stl-r1", "stl-r2").`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passageOrStimulus: { type: Type.STRING },
            questions: { type: Type.ARRAY, items: mcqSchema },
            retakeQuestions: { type: Type.ARRAY, items: mcqSchema },
          },
          required: ["passageOrStimulus", "questions", "retakeQuestions"],
        },
      };

    case "stage_test_grammar_vocab":
      return {
        systemInstruction,
        prompt: `Create the Grammar & Vocabulary part of the ${spec.stageId} stage test testing "${spec.grammarTopic}" and core words (${coreWordNames}): short instruction stimulus, 2 primary MCQs ("stg-1", "stg-2"), and 2 distinct retakeQuestions ("stg-r1", "stg-r2").`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passageOrStimulus: { type: Type.STRING },
            questions: { type: Type.ARRAY, items: mcqSchema },
            retakeQuestions: { type: Type.ARRAY, items: mcqSchema },
          },
          required: ["passageOrStimulus", "questions", "retakeQuestions"],
        },
      };

    case "stage_test_writing":
      return {
        systemInstruction,
        prompt: `Create the Writing part of the ${spec.stageId} stage test: a prompt asking for 2 polite A1 sentences using stage blocks, rubricPrompt, and minWords (10).`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passageOrStimulus: { type: Type.STRING },
            rubricPrompt: { type: Type.STRING },
            minWords: { type: Type.INTEGER },
          },
          required: ["passageOrStimulus", "rubricPrompt", "minWords"],
        },
      };

    case "stage_test_speaking":
      return {
        systemInstruction,
        prompt: `Create the Speaking part of the ${spec.stageId} stage test: a single clear read-aloud / spoken request sentence (8-14 words) using stage blocks, rubricPrompt, and minWords (8).`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passageOrStimulus: { type: Type.STRING },
            rubricPrompt: { type: Type.STRING },
            minWords: { type: Type.INTEGER },
          },
          required: ["passageOrStimulus", "rubricPrompt", "minWords"],
        },
      };

    default:
      throw new Error(`Unsupported unitKind: ${unitKind}`);
  }
}

export function normalizeGeneratedPayload(unitKind, raw, spec, context = {}) {
  const coreMap = new Map(spec.coreWords.map((w) => [w.word.toLowerCase(), w]));
  const blockSpecMap = new Map(spec.blocks.map((b) => [b.id, b]));

  const buildGlossary = () => {
    const wordsSource = context.personalWords ?? [];
    return spec.coreWords.map((cw) => {
      const match = wordsSource.find((p) => p.word.toLowerCase() === cw.word.toLowerCase());
      return {
        word: cw.word,
        normalized: cw.word.toLowerCase(),
        englishDefinition: match?.definition ?? `Core A1 ${cw.partOfSpeech}: ${cw.word}.`,
        synonyms: match?.synonyms ?? [],
        arabicHint: cw.arabicHint ?? null,
        sentence: match?.exampleSentences?.[0] ?? cw.word,
        wordAudioRef: null,
        sentenceAudioRef: null,
      };
    });
  };

  switch (unitKind) {
    case "grammar_rule": {
      const soundSpec = coreMap.get(String(raw.soundWordCard?.word ?? "").toLowerCase());
      return {
        kind: "grammar_rule",
        grammarTopic: raw.grammarTopic,
        boardCards: [
          {
            id: raw.explanationCard.id || "wb-1",
            kind: "explanation",
            title: raw.explanationCard.title,
            ruleSummary: raw.explanationCard.ruleSummary,
            examples: raw.explanationCard.examples,
            arabicHint: null,
          },
          {
            id: raw.comparisonCard.id || "wb-2",
            kind: "comparison",
            title: raw.comparisonCard.title,
            leftLabel: raw.comparisonCard.leftLabel,
            rightLabel: raw.comparisonCard.rightLabel,
            rows: raw.comparisonCard.rows,
          },
          {
            id: raw.soundWordCard.id || "wb-3",
            kind: "sound_word",
            word: raw.soundWordCard.word,
            ipa: raw.soundWordCard.ipa ?? null,
            englishDefinition: raw.soundWordCard.englishDefinition,
            synonyms: raw.soundWordCard.synonyms ?? [],
            sentence: raw.soundWordCard.sentence,
            arabicHint: soundSpec?.arabicHint ?? null,
            audioRef: null,
          },
          {
            id: raw.exerciseCard.id || "wb-4",
            kind: "exercise",
            format: "multiple_choice",
            prompt: raw.exerciseCard.prompt,
            options: raw.exerciseCard.options,
            correctAnswer: raw.exerciseCard.correctAnswer,
            explanation: raw.exerciseCard.explanation,
          },
        ],
        quizItems: raw.quizItems,
      };
    }

    case "personal_words": {
      const items = (raw.items ?? []).map((item) => {
        const specItem = coreMap.get(String(item.word ?? "").toLowerCase());
        return {
          id: specItem?.id ?? item.id,
          word: specItem?.word ?? item.word,
          partOfSpeech: specItem?.partOfSpeech ?? item.partOfSpeech,
          definition: item.definition,
          synonyms: item.synonyms ?? [],
          arabicHint: specItem?.arabicHint ?? null,
          exampleSentences: item.exampleSentences,
          audioRef: null,
          practiceSteps: ["listen", "spell", "speak", "sentences", "test"],
        };
      });
      return {
        kind: "personal_words",
        maxWords: 3,
        coreStageWords: items,
      };
    }

    case "listening_guided": {
      const segments = (raw.segments ?? []).map((seg, i) => ({
        id: seg.id || `${spec.stageId.toLowerCase()}-s${i + 1}`,
        text: seg.text,
        start_ms: i * 4500,
        end_ms: i * 4500 + 4200,
        confidence: 1,
      }));
      return {
        kind: "listening_guided",
        source: "story_segments",
        storyId: `${spec.stageId.toLowerCase()}-story`,
        storyTitle: raw.storyTitle,
        isMockTiming: true,
        audioRef: null,
        segments,
        comprehensionQuestions: raw.comprehensionQuestions,
        glossary: buildGlossary(),
        dictationSentences: raw.dictationSentences ?? [],
      };
    }

    case "shadowing":
      return {
        kind: "shadowing",
        storyId: `${spec.stageId.toLowerCase()}-story`,
        maxAttempts: 3,
        passThresholdPct: 75,
        sentences: (raw.sentences ?? []).map((s, idx) => ({
          id: s.id || `${spec.stageId.toLowerCase()}-sh-${idx + 1}`,
          text: s.text,
          audioRef: null,
        })),
      };

    case "listening_final":
      return {
        kind: "listening_final",
        source: "story_segments",
        storyId: `${spec.stageId.toLowerCase()}-story`,
        storyTitle: context.storyTitle ?? spec.title,
        audioRef: null,
        segments: context.storySegments ?? [],
        summaryPrompt: raw.summaryPrompt,
        checkQuestion: raw.checkQuestion,
      };

    case "blocks":
      return {
        kind: "blocks",
        drillLevels: ["order_template", "fill_with_my_words", "free_sentence"],
        blocks: (raw.blocks ?? []).map((b) => {
          const specBlk = blockSpecMap.get(b.id);
          return {
            id: b.id,
            frame: specBlk?.frame ?? b.frame,
            arabicHint: specBlk?.arabicHint ?? null,
            exampleSentence: b.exampleSentence,
            templateTokens: b.templateTokens,
            slots: b.slots,
          };
        }),
      };

    case "reading":
      return {
        kind: "reading",
        title: raw.title,
        text: raw.text,
        tokens: context.coverageReport?.tokens ?? [],
        coverageMetadata: {
          targetMinPct: 95,
          targetMaxPct: 98,
          verifiedPct: context.coverageReport?.coveragePct ?? 0,
          unknownWords: context.coverageReport?.unknownWords ?? [],
        },
        glossary: buildGlossary(),
        comprehensionQuestions: raw.comprehensionQuestions,
      };

    case "writing":
      return {
        kind: "writing",
        prompt: raw.prompt,
        minWords: raw.minWords,
        rubric: raw.rubric,
        modelAnswer: raw.modelAnswer,
        targetBlocks: raw.targetBlocks,
        arabicHint: null,
      };

    case "stage_test_reading":
      return {
        kind: "stage_test_reading",
        skillPart: "reading",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: raw.passageOrStimulus,
        questions: raw.questions,
        retakeQuestions: raw.retakeQuestions,
      };

    case "stage_test_listening":
      return {
        kind: "stage_test_listening",
        skillPart: "listening",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: raw.passageOrStimulus,
        questions: raw.questions,
        retakeQuestions: raw.retakeQuestions,
      };

    case "stage_test_grammar_vocab":
      return {
        kind: "stage_test_grammar_vocab",
        skillPart: "grammar_vocab",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: raw.passageOrStimulus,
        questions: raw.questions,
        retakeQuestions: raw.retakeQuestions,
      };

    case "stage_test_writing":
      return {
        kind: "stage_test_writing",
        skillPart: "writing",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: raw.passageOrStimulus,
        rubricPrompt: raw.rubricPrompt,
        minWords: raw.minWords,
        questions: [],
        retakeQuestions: [],
      };

    case "stage_test_speaking":
      return {
        kind: "stage_test_speaking",
        skillPart: "speaking",
        minSkillPct: 60,
        minOverallPct: 80,
        passageOrStimulus: raw.passageOrStimulus,
        rubricPrompt: raw.rubricPrompt,
        minWords: raw.minWords,
        questions: [],
        retakeQuestions: [],
      };

    default:
      throw new Error(`Unsupported unitKind: ${unitKind}`);
  }
}
