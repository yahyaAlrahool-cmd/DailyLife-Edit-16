import { z } from "zod";
import { A2_FUNCTION_WORDS } from "@/lib/path/a2-builder";
import { checkReadabilityCoverage, lemmatizeToken } from "@/lib/path/readability";
import {
  a1CoreWordSchema,
  a1StageTestPartSchema,
  countWordsInSentence,
  splitIntoSentences,
  type A1CoreWord,
} from "@/lib/path/stage-builder";
import {
  buildDerivedWord,
  decomposeWord,
  PHASE_2_AFFIXES,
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

export const B_EXTRA_FUNCTION_WORDS: readonly string[] = [
  "although",
  "though",
  "however",
  "moreover",
  "furthermore",
  "therefore",
  "consequently",
  "meanwhile",
  "despite",
  "whereas",
  "unlike",
  "instead",
  "whether",
  "unless",
  "provided",
  "otherwise",
  "besides",
  "nevertheless",
  "nonetheless",
  "whom",
  "whose",
  "whatever",
  "whenever",
  "wherever",
  "whoever",
  "used",
  "being",
  "been",
  "having",
  "getting",
  "become",
  "became",
  "becomes",
  "seem",
  "seemed",
  "seems",
  "appear",
  "appeared",
  "among",
  "within",
  "throughout",
  "toward",
  "towards",
  "beyond",
  "against",
  "beside",
  "per",
  "via",
  "due",
  "according",
  "such",
  "same",
  "different",
  "similar",
  "various",
  "several",
  "none",
  "less",
  "least",
  "fewer",
  "fewest",
  "rather",
  "even",
  "always",
  "rarely",
  "seldom",
  "actually",
  "especially",
  "particularly",
  "generally",
  "clearly",
  "likely",
  "unlikely",
  "perhaps",
  "maybe",
  "probably",
  "possibly",
  "certainly",
  "definitely",
  "apparently",
  "roughly",
  "nearly",
  "hardly",
  "barely",
  "merely",
  "simply",
  "else",
  "own",
  "myself",
  "yourself",
  "himself",
  "herself",
  "itself",
  "ourselves",
  "themselves",
  "anyone",
  "nobody",
  "everyone",
  "everywhere",
  "somewhere",
  "nowhere",
  "thing",
  "things",
  "way",
  "ways",
  "person",
  "people",
  "time",
  "times",
  "place",
  "places",
  "part",
  "parts",
  "case",
  "point",
  "fact",
  "reason",
  "reasons",
  "result",
  "results",
  "example",
  "problem",
  "idea",
  "ideas",
  "work",
  "works",
  "working",
  "worked",
  "help",
  "helps",
  "helped",
  "make",
  "makes",
  "made",
  "making",
  "take",
  "takes",
  "took",
  "taken",
  "taking",
  "give",
  "gives",
  "gave",
  "given",
  "giving",
  "get",
  "gets",
  "got",
  "gotten",
  "getting",
  "keep",
  "keeps",
  "kept",
  "keeping",
  "put",
  "puts",
  "putting",
  "set",
  "sets",
  "setting",
  "tell",
  "tells",
  "told",
  "telling",
  "say",
  "says",
  "said",
  "saying",
  "ask",
  "asks",
  "asked",
  "asking",
  "know",
  "knows",
  "knew",
  "known",
  "think",
  "thinks",
  "thought",
  "thinking",
  "feel",
  "feels",
  "felt",
  "feeling",
  "find",
  "finds",
  "found",
  "finding",
  "show",
  "shows",
  "showed",
  "shown",
  "try",
  "tries",
  "tried",
  "trying",
  "use",
  "uses",
  "using",
  "want",
  "wants",
  "wanted",
  "need",
  "needs",
  "needed",
  "look",
  "looks",
  "looked",
  "looking",
  "come",
  "comes",
  "came",
  "coming",
  "go",
  "goes",
  "went",
  "gone",
  "see",
  "sees",
  "saw",
  "seen",
  "able",
  "unable",
  "shall",
  "may",
  "ought",
  "needn't",
  "hadn't",
  "wouldn't",
  "couldn't",
  "shouldn't",
  "hadn",
  "wouldn",
  "couldn",
  "she'd",
  "he'd",
  "they'd",
  "we'd",
  "you'd",
  "she'll",
  "he'll",
  "they'll",
  "you'll",
  "they've",
  "you've",
  "there'll",
  "who's",
  "who'll",
  "good",
  "bad",
  "new",
  "old",
  "long",
  "short",
  "early",
  "late",
  "high",
  "low",
  "right",
  "wrong",
  "true",
  "false",
  "real",
  "clear",
  "hard",
  "easy",
  "full",
  "ready",
  "best",
  "better",
  "worse",
  "worst",
  "second",
  "third",
  "both",
  "either",
  "neither",
  "each",
  "every",
  "all",
  "some",
  "any",
  "many",
  "much",
  "more",
  "most",
  "own",
  "back",
  "away",
  "together",
  "alone",
  "across",
  "along",
  "during",
  "without",
  "through",
  "over",
  "under",
  "after",
  "before",
  "while",
  "until",
  "since",
  "then",
  "once",
  "twice",
  "often",
  "usually",
  "sometimes",
  "already",
  "soon",
  "later",
  "today",
  "tomorrow",
  "yesterday",
  "morning",
  "evening",
  "night",
  "week",
  "month",
  "year",
  "home",
  "house",
  "room",
  "city",
  "town",
  "street",
  "road",
  "water",
  "food",
  "book",
  "books",
  "word",
  "words",
  "line",
  "page",
  "pages",
  "name",
  "names",
  "friend",
  "friends",
  "family",
  "team",
  "group",
  "class",
  "school",
  "office",
  "shop",
  "store",
  "plan",
  "plans",
  "note",
  "notes",
  "story",
  "letter",
  "email",
  "message",
  "call",
  "help",
  "hand",
  "day",
  "days",
  "hour",
  "hours",
  "minute",
  "minutes",
  // General-service B-level known words (numbers, high-frequency verbs/nouns/adverbs, irregular forms)
  "zero",
  "ten",
  "twelve",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "hundred",
  "hundreds",
  "about",
  "above",
  "around",
  "below",
  "almost",
  "again",
  "another",
  "first",
  "last",
  "next",
  "only",
  "just",
  "very",
  "still",
  "already",
  "ever",
  "never",
  "often",
  "sometimes",
  "usually",
  "as",
  "far",
  "extra",
  "main",
  "whole",
  "single",
  "basic",
  "simple",
  "daily",
  "weekly",
  "monthly",
  "nightly",
  "local",
  "public",
  "social",
  "natural",
  "regular",
  "familiar",
  "ordinary",
  "friendly",
  "helpful",
  "patient",
  "polite",
  "calm",
  "calmly",
  "quiet",
  "quietly",
  "quick",
  "quickly",
  "slow",
  "slowly",
  "careful",
  "carefully",
  "careless",
  "carelessly",
  "safely",
  "easily",
  "happily",
  "politely",
  "sincerely",
  "warmly",
  "truly",
  "equally",
  "altogether",
  "initially",
  "finally",
  "recently",
  "currently",
  "steadily",
  "directly",
  "add",
  "agree",
  "build",
  "built",
  "bring",
  "brought",
  "buy",
  "bought",
  "choose",
  "chose",
  "chosen",
  "close",
  "closed",
  "cost",
  "create",
  "discuss",
  "drive",
  "driven",
  "enter",
  "explain",
  "fit",
  "fix",
  "forget",
  "forgot",
  "forgotten",
  "grow",
  "grew",
  "grown",
  "guess",
  "hear",
  "heard",
  "hold",
  "held",
  "learn",
  "learns",
  "learned",
  "learner",
  "learners",
  "leave",
  "left",
  "leaving",
  "live",
  "match",
  "mean",
  "meaning",
  "meant",
  "meet",
  "met",
  "miss",
  "missed",
  "move",
  "moved",
  "moving",
  "offer",
  "offered",
  "open",
  "pass",
  "passed",
  "pay",
  "paid",
  "practice",
  "practicing",
  "reach",
  "reached",
  "realize",
  "realized",
  "receive",
  "received",
  "repeat",
  "replace",
  "reply",
  "require",
  "required",
  "ride",
  "rise",
  "run",
  "ran",
  "save",
  "saved",
  "sell",
  "sold",
  "send",
  "sent",
  "sit",
  "sits",
  "sat",
  "sitting",
  "smile",
  "smiled",
  "speak",
  "spoke",
  "spoken",
  "speaking",
  "spend",
  "spent",
  "stand",
  "stood",
  "stay",
  "stop",
  "sweep",
  "teach",
  "taught",
  "test",
  "tested",
  "testing",
  "understand",
  "understood",
  "wait",
  "walk",
  "worry",
  "write",
  "wrote",
  "written",
  "action",
  "adult",
  "adults",
  "air",
  "audio",
  "autumn",
  "baker",
  "bakery",
  "base",
  "board",
  "boat",
  "bookshop",
  "bookstore",
  "breakfast",
  "building",
  "buildings",
  "cafe",
  "chair",
  "chapter",
  "chapters",
  "child",
  "children",
  "classroom",
  "classrooms",
  "clock",
  "cloth",
  "club",
  "cold",
  "colleague",
  "colleagues",
  "community",
  "conversation",
  "conversations",
  "corner",
  "course",
  "desk",
  "dictionary",
  "dictionaries",
  "dream",
  "driver",
  "energy",
  "eye",
  "floor",
  "front",
  "garden",
  "glass",
  "grammar",
  "green",
  "hall",
  "history",
  "hospital",
  "hospitals",
  "ice",
  "job",
  "lamp",
  "lamps",
  "language",
  "lesson",
  "lessons",
  "library",
  "list",
  "manager",
  "memory",
  "memories",
  "mistake",
  "mistakes",
  "neighbor",
  "neighbors",
  "neighborhood",
  "noise",
  "noisy",
  "online",
  "outdoor",
  "paint",
  "painted",
  "paper",
  "parent",
  "parents",
  "past",
  "peace",
  "peaceful",
  "pen",
  "pens",
  "phone",
  "phrase",
  "phrases",
  "present",
  "public",
  "question",
  "questions",
  "radio",
  "safety",
  "science",
  "screen",
  "screens",
  "secret",
  "sentence",
  "sentences",
  "shelf",
  "shelves",
  "sign",
  "sound",
  "sounds",
  "space",
  "spaces",
  "speech",
  "square",
  "stage",
  "step",
  "steps",
  "stone",
  "storm",
  "storms",
  "student",
  "students",
  "study",
  "sun",
  "sweet",
  "table",
  "teacher",
  "teachers",
  "tone",
  "traffic",
  "traveler",
  "travelers",
  "tree",
  "trees",
  "trust",
  "university",
  "upstairs",
  "verb",
  "verbs",
  "visitor",
  "visitors",
  "vocabulary",
  "voice",
  "weather",
  "weekday",
  "weekdays",
  "winter",
  "wood",
  "wooden",
  "workshop",
  "workshops",
  "young",
];

export const B_FUNCTION_WORDS: readonly string[] = [
  ...new Set([...A2_FUNCTION_WORDS, ...B_EXTRA_FUNCTION_WORDS]),
];

export const bWordFamilyItemSchema = z.object({
  baseWord: z.string().min(1),
  affix: z.enum(["un-", "re-", "dis-", "-ness", "-ly", "-ment"]),
  derivedWord: z.string().min(1),
  partOfSpeech: z.string().min(1),
  example: z.string().min(1),
});

export const bWordFamilySectionSchema = z.object({
  affixes: z.tuple([
    z.literal("un-"),
    z.literal("re-"),
    z.literal("dis-"),
    z.literal("-ness"),
    z.literal("-ly"),
    z.literal("-ment"),
  ]),
  approvedDictionary: z.array(z.string().min(1)).min(10),
  items: z.array(bWordFamilyItemSchema).min(6),
});

export const bStageContentSchema = z.object({
  id: z.string().regex(/^(B1|B2)-[1-8]$/),
  level: z.enum(["B1", "B2"]),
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
    minWords: z.number().int().min(18).max(80),
    rubric: z.array(z.string().min(1)).min(3),
    modelAnswer: z.string().min(1),
    targetBlocks: z.array(z.string().min(1)).min(2),
    arabicHint: z.null(),
  }),
  wordFamily: bWordFamilySectionSchema.optional(),
  stageTest: z.object({
    reading: a1StageTestPartSchema,
    listening: a1StageTestPartSchema,
    grammar_vocab: a1StageTestPartSchema,
    writing: a1StageTestPartSchema,
    speaking: a1StageTestPartSchema,
  }),
});

export type BStageContent = z.infer<typeof bStageContentSchema>;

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
  "couldn't": ["could", "not"],
  "wouldn't": ["would", "not"],
  "haven't": ["have", "not"],
  "hasn't": ["has", "not"],
  "hadn't": ["had", "not"],
  "i'd": ["i", "would"],
  "i'll": ["i", "will"],
  "we'll": ["we", "will"],
  "i've": ["i", "have"],
  "we've": ["we", "have"],
  "they've": ["they", "have"],
  "you've": ["you", "have"],
  "she'd": ["she", "would"],
  "he'd": ["he", "would"],
  "they'd": ["they", "would"],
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
  if (clean.endsWith("ly") && set.has(clean.slice(0, -2))) return true;
  if (clean.endsWith("ness") && set.has(clean.slice(0, -4))) return true;
  if (clean.endsWith("ment") && set.has(clean.slice(0, -4))) return true;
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

export function buildBStageDefinition(
  rawContent: BStageContent,
  earlierStageCoreWords: readonly string[] = [],
): StageDefinition {
  const content = bStageContentSchema.parse(rawContent);
  const slug = content.id.toLowerCase();
  const stageWordTokens = content.coreWords.flatMap((w) => expandWords(w.word));

  const readability = checkReadabilityCoverage({
    text: content.reading.text,
    knownWords: [...B_FUNCTION_WORDS, ...earlierStageCoreWords],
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
      title: "8b. Word Families II: un-, re-, dis-, -ness, -ly, -ment",
      estimatedMin: 10,
      completed: false,
      payload: {
        kind: "word_family",
        availableFromLevel: content.level,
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
        minWords: content.stageTest.writing.minWords ?? 20,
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
        minWords: content.stageTest.speaking.minWords ?? 12,
        questions: content.stageTest.speaking.setA,
        retakeQuestions: content.stageTest.speaking.setB,
      },
    },
  );

  return stageDefinitionSchema.parse({
    id: content.id,
    level: content.level,
    stageNumber: content.stageNumber,
    title: `${content.id} · ${content.title}`,
    description: content.description,
    wordFamilyEnabled: hasWordFamily,
    units,
  });
}

export type BStageValidationResult = {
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
 * Same strict standards as A1/A2, never relaxed:
 * - Reading coverage >= 95% against earlier stages + current stage + B function words
 * - >= 20% cumulative reuse of earlier-stage core words in reading & blocks
 * - All block slot words allowed
 * - All sentences <= 12 words
 * - No duplicate question IDs, prompts, or options; correctAnswer in options
 * - All arabicHint === null
 * - For B1-7: wordFamily items verified against approved dictionary via PHASE_2_AFFIXES
 */
export function validateBStageContent(
  rawContent: BStageContent,
  earlierStageCoreWords: readonly string[] = [],
): BStageValidationResult {
  const errors: string[] = [];
  const parsed = bStageContentSchema.safeParse(rawContent);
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
  const stage = buildBStageDefinition(content, earlierStageCoreWords);

  if (content.id === "B1-7" && !content.wordFamily) {
    errors.push("B1-7 must include Word Families II (un-, re-, dis-, -ness, -ly, -ment)");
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
      const decomposed = decomposeWord(item.derivedWord, dict, PHASE_2_AFFIXES);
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
  if (storyWordCount < 90 || storyWordCount > 210) {
    errors.push(`Story word count ${storyWordCount} outside B-level range (90-210)`);
  }

  const readingWordCount = countWordsInSentence(content.reading.text);
  if (readingWordCount < 90 || readingWordCount > 320) {
    errors.push(`Reading word count ${readingWordCount} outside B-level range (90-320)`);
  }

  const stageWordTokens = content.coreWords.flatMap((w) => expandWords(w.word));
  const readability = checkReadabilityCoverage({
    text: content.reading.text,
    knownWords: [...B_FUNCTION_WORDS, ...earlierStageCoreWords],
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
    ...B_FUNCTION_WORDS,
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
