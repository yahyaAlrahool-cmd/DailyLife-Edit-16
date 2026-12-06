import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import type { ExplainContext, ExplanationResult } from "@/lib/simple/explain/types";
import type { MyWordRecord, OxfordWord, Word350Entry } from "@/lib/simple/schemas";

const COMMON_A1_GLOSSES: Record<string, string> = {
  teacher: "a person who teaches students",
  story: "a short tale or series of events",
  small: "little in size, not big",
  morning: "the early part of the day",
  school: "the place where students learn",
  short: "not long",
  class: "a group of students learning together",
  room: "a closed space inside a building",
  window: "a glass opening in a wall",
  windows: "glass openings in a wall",
  kite: "a light toy that flies in the wind",
  classmate: "another student in your class",
  friendly: "kind and nice to others",
  question: "something you ask to find out",
  answer: "what you say or write back",
  calm: "peaceful and quiet",
  listen: "pay attention with your ears",
  write: "put words on paper or a screen",
  read: "look at words and understand them",
  smile: "look happy with your mouth",
  share: "let someone else use part of something",
  learn: "get new knowledge or a skill",
  notebook: "a small book for writing notes",
  desk: "a table where you study or work",
  fresh: "new and clean",
  bright: "full of light",
  break: "a short rest between lessons",
  ready: "prepared to start",
  simple: "easy to understand",
  clear: "easy to see or understand",
  wide: "broad from side to side",
  friend: "someone you like and trust",
  take: "pick up or receive something",
  include: "make something part of a group",
  student: "someone who learns at school",
  boy: "a young male person",
  pen: "a tool for writing with ink",
  sunlight: "light from the sun",
  town: "a place where people live, smaller than a city",
  name: "what a person or thing is called",
  coffee: "a warm dark drink",
  water: "a clear drink everyone needs",
  paper: "thin sheets for writing on",
  music: "organized sounds or songs",
  table: "a flat surface on legs",
  for: "a preposition showing purpose or receiver",
  they: "a pronoun for more than one person or thing",
  with: "a preposition meaning together or using",
  but: "a word showing contrast between ideas",
};

interface WordInfo {
  word: string;
  pos: string;
  glossEn: string;
  ar: string | null;
  arSource?: "verified" | "draft";
}

function lookupWordInfo(
  wordRaw: string,
  ctx?: {
    words350?: readonly Word350Entry[];
    oxford?: readonly OxfordWord[];
    myWords?: readonly MyWordRecord[];
  },
): WordInfo {
  const clean = wordRaw.trim().toLowerCase();
  const w350 = ctx?.words350?.find((w) => w.word.toLowerCase() === clean);
  const ox = ctx?.oxford?.find((o) => o.word.toLowerCase() === clean);
  const mine = ctx?.myWords?.find((m) => m.word.toLowerCase() === clean);

  const pos = w350?.pos ?? ox?.pos ?? mine?.pos ?? "word";

  const rawMineMeaning = mine?.meaningEn?.trim() ?? "";
  const isPlaceholder =
    !rawMineMeaning ||
    rawMineMeaning.startsWith("Used in ") ||
    rawMineMeaning.startsWith("Saved from ");

  const glossEn =
    (!isPlaceholder ? rawMineMeaning : null) ??
    COMMON_A1_GLOSSES[clean] ??
    (w350?.exampleEn ? `a ${pos} used like "${w350.exampleEn}"` : `a ${pos} with a different meaning`);

  const verifiedAr = w350?.arMeaning ?? mine?.meaningAr ?? null;
  const draftAr = AR_DRAFT.words[clean] ?? null;
  const ar = verifiedAr ?? draftAr;
  const arSource = verifiedAr ? ("verified" as const) : draftAr ? ("draft" as const) : undefined;

  return {
    word: wordRaw.trim(),
    pos,
    glossEn,
    ar,
    ...(arSource ? { arSource } : {}),
  };
}

/**
 * Plain-code Word Quiz explainer:
 * compares the meaning/role of the user's chosen word vs the correct word in plain English,
 * adding a short Arabic line when verified or AR_DRAFT data exists (never inventing Arabic).
 */
export function explainWordQuizChoice(ctx: ExplainContext): ExplanationResult {
  const userInfo = lookupWordInfo(ctx.userAnswer, ctx.context);
  const correctInfo = lookupWordInfo(ctx.correctAnswer, ctx.context);

  const sentenceHint = ctx.context?.sentence
    ? ` in "${ctx.context.sentence}"`
    : " in this sentence";

  const why = `"${userInfo.word}" (${userInfo.pos}) means ${userInfo.glossEn}, so it does not fit${sentenceHint}. "${correctInfo.word}" (${correctInfo.pos}) means ${correctInfo.glossEn}.`;

  let arWhy: string | null = null;
  let arWhySource: "verified" | "draft" | undefined;
  if (userInfo.ar && correctInfo.ar) {
    arWhy = `${userInfo.word} = ${userInfo.ar} · ${correctInfo.word} = ${correctInfo.ar}`;
    arWhySource =
      userInfo.arSource === "verified" && correctInfo.arSource === "verified"
        ? "verified"
        : "draft";
  } else if (correctInfo.ar) {
    arWhy = `${correctInfo.word} = ${correctInfo.ar}`;
    arWhySource = correctInfo.arSource;
  } else if (userInfo.ar) {
    arWhy = `${userInfo.word} = ${userInfo.ar}`;
    arWhySource = userInfo.arSource;
  }

  return {
    why,
    tip: `Remember "${correctInfo.word}" (${correctInfo.pos}) = ${correctInfo.glossEn}.`,
    patternTag: `word-quiz-${correctInfo.pos}`,
    arWhy,
    ...(arWhySource ? { arWhySource } : {}),
  };
}
