import type { UiLang, UiPair } from "@/content/simple/ui-strings";
import type { GrammarRuleLessonStage } from "@/lib/simple/schemas";

export interface GrammarDiscoverToken {
  text: string;
  isNoun: boolean;
}

export interface GrammarNounCategory {
  id: "people" | "places" | "things" | "animals" | "ideas";
  title: UiPair;
  examplesEn: string;
}

export interface GrammarFindNounToken {
  display: string;
  clean: string;
  isNoun: boolean;
}

export interface GrammarFindNounItem {
  id: string;
  sentence: string;
  tokens: readonly GrammarFindNounToken[];
  nounIndices: readonly number[];
}

export interface GrammarQuickCheckQuestion {
  id: string;
  prompt: UiPair;
  options: readonly string[];
  correctAnswer: string;
}

export interface GrammarStageCardMeta {
  stage: GrammarRuleLessonStage;
  number: 1 | 2 | 3 | 4;
  durationMin: number;
  cardTitle: UiPair;
  headerLabel: UiPair;
}

export interface GrammarRuleLessonDefinition {
  ruleId: 1;
  totalRules: 17;
  levelCode: "A1";
  totalBudgetMinutes: 12;
  quickCheckPassCount: 4;
  headerBadgeEn: string;
  title: UiPair;
  levelBadge: UiPair;
  overviewDescription: UiPair;
  stages: readonly GrammarStageCardMeta[];
  discover: {
    tokens: readonly GrammarDiscoverToken[];
    nounTag: {
      en: string;
      arPrefix: string;
      arEnglishSuffix: string;
    };
    explanation: UiPair;
  };
  categories: {
    definitionEn: string;
    definitionAr: string;
    items: readonly GrammarNounCategory[];
  };
  practice: {
    instruction: UiPair;
    items: readonly GrammarFindNounItem[];
    correctFeedback: UiPair;
    wrongFeedback: UiPair;
    missingNounReason: UiPair;
    lessonCompleteFeedback: UiPair;
    formatWrongWordReason: (wrongWord: string, lang: UiLang) => string;
  };
  quickCheck: {
    instruction: UiPair;
    questions: readonly GrammarQuickCheckQuestion[];
    wrongReason: UiPair;
    formatNotPassedSummary: (score: number, total: number, lang: UiLang) => string;
  };
  complete: {
    headline: UiPair;
  };
  controls: {
    start: UiPair;
    next: UiPair;
    check: UiPair;
    tryAgain: UiPair;
    nextRule: UiPair;
    back: string;
    pause: string;
    resume: string;
    exit: string;
    pausedOverlayTitle: UiPair;
    leftSuffix: string;
  };
}

function buildTokens(sentence: string, nounWordsLower: readonly string[]): GrammarFindNounToken[] {
  const nounSet = new Set(nounWordsLower.map((w) => w.toLowerCase()));
  return sentence.split(" ").map((raw) => {
    const clean = raw.replace(/[.,!?;:]+$/g, "");
    return {
      display: raw,
      clean,
      isNoun: nounSet.has(clean.toLowerCase()),
    };
  });
}

function makePracticeItem(
  id: string,
  sentence: string,
  nounWordsLower: readonly string[],
): GrammarFindNounItem {
  const tokens = buildTokens(sentence, nounWordsLower);
  const nounIndices = tokens.reduce<number[]>((acc, tok, idx) => {
    if (tok.isNoun) acc.push(idx);
    return acc;
  }, []);
  return {
    id,
    sentence,
    tokens,
    nounIndices,
  };
}

export const GRAMMAR_RULE_1_PARTS_OF_SPEECH: GrammarRuleLessonDefinition = {
  ruleId: 1,
  totalRules: 17,
  levelCode: "A1",
  totalBudgetMinutes: 12,
  quickCheckPassCount: 4,
  headerBadgeEn: "Grammar 1 of 17",
  title: {
    en: "Parts of Speech",
    ar: "أجزاء الكلام",
  },
  levelBadge: {
    en: "A1 · Rule 1",
    ar: "Parts of Speech",
  },
  overviewDescription: {
    en: "In this rule, you will learn the parts of speech in English and start with nouns and how they are used in sentences.",
    ar: "في هذه المرحلة، ستتعرف على أجزاء الكلام في اللغة الإنجليزية، وتبدأ بفهم الأسماء وكيفية استخدامها في الجمل.",
  },
  stages: [
    {
      stage: "discover",
      number: 1,
      durationMin: 2,
      cardTitle: {
        en: "Discover parts of speech",
        ar: "اكتشف أجزاء الكلام",
      },
      headerLabel: {
        en: "1 · Discover",
        ar: "١ · اكتشف",
      },
    },
    {
      stage: "categories",
      number: 2,
      durationMin: 4,
      cardTitle: {
        en: "What is a noun?",
        ar: "ما هو الاسم؟",
      },
      headerLabel: {
        en: "2 · What is a noun?",
        ar: "٢ · ما هو الاسم؟",
      },
    },
    {
      stage: "practice",
      number: 3,
      durationMin: 3,
      cardTitle: {
        en: "Find the noun",
        ar: "جد الاسم",
      },
      headerLabel: {
        en: "3 · Find the noun",
        ar: "٣ · جد الاسم",
      },
    },
    {
      stage: "quick_check",
      number: 4,
      durationMin: 3,
      cardTitle: {
        en: "Quick check",
        ar: "اختبار سريع",
      },
      headerLabel: {
        en: "4 · Quick check",
        ar: "٤ · اختبار سريع",
      },
    },
  ],
  discover: {
    tokens: [
      { text: "The", isNoun: false },
      { text: "student", isNoun: true },
      { text: "reads a", isNoun: false },
      { text: "book", isNoun: true },
    ],
    nounTag: {
      en: "Noun",
      arPrefix: "اسم",
      arEnglishSuffix: "Noun",
    },
    explanation: {
      en: "In English, words belong to different types, and each type has its own role in building a sentence.",
      ar: "في اللغة الإنجليزية، تنقسم الكلمات إلى أنواع مختلفة، ولكل نوع دور معين في تكوين الجملة.",
    },
  },
  categories: {
    definitionEn: "A noun is a word that names a person, place, thing, animal, or idea.",
    definitionAr: "الاسم هو كلمة تُستخدم لتسمية شخص أو مكان أو شيء أو حيوان أو فكرة.",
    items: [
      {
        id: "people",
        title: { en: "People", ar: "أشخاص" },
        examplesEn: "Ahmed · Teacher",
      },
      {
        id: "places",
        title: { en: "Places", ar: "أماكن" },
        examplesEn: "School · City",
      },
      {
        id: "things",
        title: { en: "Things", ar: "أشياء" },
        examplesEn: "Book · Phone",
      },
      {
        id: "animals",
        title: { en: "Animals", ar: "حيوانات" },
        examplesEn: "Cat · Dog",
      },
      {
        id: "ideas",
        title: { en: "Ideas", ar: "أفكار" },
        examplesEn: "Happiness · Love",
      },
    ],
  },
  practice: {
    instruction: {
      en: "Read the sentence carefully, then select the words that are nouns.",
      ar: "اقرأ الجملة جيدًا، ثم حدد الكلمات التي تمثل أسماء.",
    },
    items: [
      makePracticeItem("r1-p1", "The boy plays football.", ["boy", "football"]),
      makePracticeItem("r1-p2", "Sara has a new phone.", ["sara", "phone"]),
      makePracticeItem("r1-p3", "My brother loves music.", ["brother", "music"]),
      makePracticeItem("r1-p4", "The school is big.", ["school"]),
    ],
    correctFeedback: {
      en: "Correct! Well done.",
      ar: "إجابة صحيحة! أحسنت.",
    },
    wrongFeedback: {
      en: "Not quite. Try again.",
      ar: "ليست الإجابة الصحيحة. حاول مرة أخرى.",
    },
    missingNounReason: {
      en: "Look closely at every word in the sentence. There is still another noun to select.",
      ar: "اقرأ كل كلمة في الجملة جيدًا، هناك اسم آخر لم تختره بعد.",
    },
    lessonCompleteFeedback: {
      en: "Well done! You completed this lesson successfully.",
      ar: "أحسنت! لقد أكملت هذا الدرس بنجاح.",
    },
    formatWrongWordReason(wrongWord: string, lang: UiLang): string {
      const clean = wrongWord.replace(/[.,!?;:]+$/g, "");
      if (lang === "ar") {
        return `الكلمة ${clean} لا تسمّي شخصًا أو شيئًا. ابحث عن كلمات تسمّي.`;
      }
      return `The word ${clean} does not name a person or a thing. Look for words that name something.`;
    },
  },
  quickCheck: {
    instruction: {
      en: "Choose the word that answers the question.",
      ar: "اختر الكلمة التي تجيب عن السؤال.",
    },
    questions: [
      {
        id: "r1-qc1",
        prompt: {
          en: "Which word is a noun?",
          ar: "أي كلمة هي اسم؟",
        },
        options: ["runs", "teacher", "happy", "quickly"],
        correctAnswer: "teacher",
      },
      {
        id: "r1-qc2",
        prompt: {
          en: "Which word names a place?",
          ar: "أي كلمة تسمّي مكانًا؟",
        },
        options: ["eat", "school", "blue", "write"],
        correctAnswer: "school",
      },
      {
        id: "r1-qc3",
        prompt: {
          en: "Which word names an animal?",
          ar: "أي كلمة تسمّي حيوانًا؟",
        },
        options: ["cat", "small", "read", "open"],
        correctAnswer: "cat",
      },
      {
        id: "r1-qc4",
        prompt: {
          en: "Which word names an idea?",
          ar: "أي كلمة تسمّي فكرة؟",
        },
        options: ["table", "happiness", "chair", "pen"],
        correctAnswer: "happiness",
      },
      {
        id: "r1-qc5",
        prompt: {
          en: 'Which word is a noun in "My sister has a red bag."?',
          ar: 'أي كلمة هي اسم في "My sister has a red bag."؟',
        },
        options: ["has", "red", "bag", "my"],
        correctAnswer: "bag",
      },
    ],
    wrongReason: {
      en: "The correct answer is not the word you chose. Think about what the noun names.",
      ar: "الإجابة الصحيحة ليست ما اخترت. فكّر فيما يسمّيه الاسم.",
    },
    formatNotPassedSummary(score: number, total: number, lang: UiLang): string {
      if (lang === "ar") {
        return `حصلت على ${score} من ${total}. تحتاج إلى ٤ من ٥ لإكمال هذه القاعدة.`;
      }
      return `You scored ${score} of ${total}. You need 4 of 5 to complete this rule.`;
    },
  },
  complete: {
    headline: {
      en: "Great! You have completed the first rule.",
      ar: "رائع! لقد أكملت المرحلة الأولى بنجاح.",
    },
  },
  controls: {
    start: { en: "Start", ar: "ابدأ" },
    next: { en: "Next", ar: "التالي" },
    check: { en: "Check", ar: "تحقّق" },
    tryAgain: { en: "Try again", ar: "حاول مرة أخرى" },
    nextRule: { en: "Next rule", ar: "القاعدة التالية" },
    back: "Back",
    pause: "Pause",
    resume: "Resume",
    exit: "Exit",
    pausedOverlayTitle: {
      en: "Paused",
      ar: "متوقف مؤقتًا",
    },
    leftSuffix: "left",
  },
};

export const GRAMMAR_RULE_LESSONS_REGISTRY: Readonly<Record<number, GrammarRuleLessonDefinition>> =
  {
    1: GRAMMAR_RULE_1_PARTS_OF_SPEECH,
  };

export function getGrammarRuleLesson(ruleId: number): GrammarRuleLessonDefinition | null {
  return GRAMMAR_RULE_LESSONS_REGISTRY[ruleId] ?? null;
}
