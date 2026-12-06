import {
  createPathFsrsCard,
  isCardDue,
  reviewPathFsrsCard,
  type FsrsRatingLabel,
} from "@/lib/path/fsrs";
import type {
  MyWordRecord,
  OxfordWord,
  Word350Entry,
  WordSourceTag,
  WordStatus,
} from "@/lib/simple/schemas";

export function formatWordSourceTag(source: WordSourceTag): string {
  if (
    source.stageId === "oxford" ||
    source.stageId === "350-list" ||
    source.stepName === "Words · Oxford" ||
    source.stepName === "Words · 350 list"
  ) {
    return `Found in: ${source.stepName}`;
  }
  return `Found in: Stage ${source.stageId} · Part ${source.part} · ${source.stepName}`;
}

export function deriveWordStatus(
  record: Pick<MyWordRecord, "fsrsCard">,
  now: Date = new Date(),
): WordStatus {
  if (record.fsrsCard.state === "New" || record.fsrsCard.reps === 0) {
    return "New";
  }
  if (isCardDue(record.fsrsCard, now)) {
    return "Due";
  }
  if (
    record.fsrsCard.state === "Review" &&
    record.fsrsCard.reps >= 2 &&
    record.fsrsCard.stability >= 3
  ) {
    return "Strong";
  }
  return "Learning";
}

export function filterMyWordsByStatus(
  records: readonly MyWordRecord[],
  filter: "All" | WordStatus,
  now: Date = new Date(),
): Array<MyWordRecord & { computedStatus: WordStatus }> {
  const enriched = records.map((rec) => ({
    ...rec,
    computedStatus: deriveWordStatus(rec, now),
  }));
  if (filter === "All") return enriched;
  return enriched.filter((rec) => rec.computedStatus === filter);
}

export function createMyWordRecord(input: {
  word: string;
  pos?: string;
  meaningEn?: string;
  meaningAr?: string | null;
  examples?: string[];
  audioUrl?: string | null;
  source: WordSourceTag;
  now?: Date;
}): MyWordRecord {
  const now = input.now ?? new Date();
  const clean = input.word.trim();
  const norm = clean.toLowerCase();
  const card = createPathFsrsCard({
    id: `simple-word-${norm}`,
    itemType: "word",
    itemId: norm,
    label: clean,
    now,
  });

  return {
    id: `word-${norm}`,
    word: clean,
    pos: input.pos ?? "word",
    meaningEn: input.meaningEn ?? `Used in "${input.source.sentenceText ?? clean}"`,
    meaningAr: input.meaningAr ?? null,
    examples: input.examples ?? (input.source.sentenceText ? [input.source.sentenceText] : []),
    audioUrl: input.audioUrl ?? null,
    source: input.source,
    status: "New",
    fsrsCard: card,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function rateMyWordWithFsrs(
  record: MyWordRecord,
  rating: FsrsRatingLabel,
  now: Date = new Date(),
): MyWordRecord {
  const nextCard = reviewPathFsrsCard(record.fsrsCard, rating, now);
  const nextStatus = deriveWordStatus({ fsrsCard: nextCard }, now);
  return {
    ...record,
    fsrsCard: nextCard,
    status: nextStatus,
    updatedAt: now.toISOString(),
  };
}

export interface WordQuizQuestion {
  word: string;
  wordId: string | null;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  whyWrong: string | null;
}

const FALLBACK_DISTRACTORS = [
  "to travel slowly by train across the hills",
  "a large wooden boat used for crossing rivers",
  "to measure temperature before cooking dinner",
  "brightly colored paint stored in metal cans",
  "a musical instrument played during winter",
  "to repair a broken bicycle wheel",
];

/**
 * Deterministic 4-option Word Quiz builder (plain code, zero AI).
 */
export function buildWordQuizQuestion(input: {
  targetWord: string;
  sentence: string;
  words350: readonly Word350Entry[];
  oxford: readonly OxfordWord[];
  myWords: readonly MyWordRecord[];
}): WordQuizQuestion {
  const targetClean = input.targetWord.trim().toLowerCase();
  const match350 = input.words350.find((w) => w.word.toLowerCase() === targetClean);
  const matchOx = input.oxford.find((w) => w.word.toLowerCase() === targetClean);
  const matchMine = input.myWords.find((w) => w.word.toLowerCase() === targetClean);

  const blanked = input.sentence.replace(
    new RegExp(`\\b${escapeRegex(input.targetWord.trim())}\\b`, "i"),
    "____",
  );

  // Build 4-word fill-in-context quiz options (best clarity when Arabic is unverified)
  const poolWords = new Set<string>();
  for (const w of input.words350) {
    if (w.word.toLowerCase() !== targetClean) poolWords.add(w.word);
  }
  for (const ox of input.oxford) {
    if (ox.word.toLowerCase() !== targetClean) poolWords.add(ox.word);
  }

  const distractors = Array.from(poolWords).slice(0, 3);
  while (distractors.length < 3) {
    const fb = FALLBACK_DISTRACTORS[distractors.length] ?? "window";
    distractors.push(fb.split(" ")[0] ?? "note");
  }

  const answerWord = match350?.word ?? matchOx?.word ?? matchMine?.word ?? input.targetWord;
  const seed = targetClean.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const correctIndex = seed % 4;
  const options = [...distractors];
  options.splice(correctIndex, 0, answerWord);

  // Only surface genuine module explanations (never placeholder "Used in ..." text)
  const rawMeaning = matchMine?.meaningEn?.trim() ?? "";
  const isSyntheticPlaceholder =
    rawMeaning.startsWith("Used in ") || rawMeaning.startsWith("Saved from ");
  const moduleExplanation = rawMeaning.length > 0 && !isSyntheticPlaceholder ? rawMeaning : null;

  return {
    word: input.targetWord,
    wordId: matchMine?.id ?? null,
    prompt: blanked.includes("____")
      ? `Choose the word that fits: "${blanked}"`
      : `Choose the matching word for this context: "${input.sentence}"`,
    options: options.slice(0, 4),
    correctIndex,
    explanation: moduleExplanation,
    whyWrong: null,
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
