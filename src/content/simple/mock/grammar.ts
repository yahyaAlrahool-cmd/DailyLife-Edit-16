import type { GrammarRule } from "@/lib/simple/schemas";

export const MOCK_GRAMMAR_RULES: GrammarRule[] = [
  {
    id: 1,
    titleEn: "Parts of speech",
    titleAr: null,
    formula: "Noun + Verb + Adjective + Adverb",
    usage: "Identify how nouns, verbs, adjectives, and adverbs work together in a clear sentence.",
    examples: [
      { en: "My teacher reads a short story.", ar: null },
      { en: "The small room feels calm today.", ar: null },
      { en: "Students listen carefully.", ar: null },
    ],
  },
  {
    id: 2,
    titleEn: "Subject pronouns",
    titleAr: null,
    formula: "I / You / He / She / It / We / They + Verb",
    usage: "Replace repeated nouns at the start of a clause with the matching subject pronoun.",
    examples: [
      { en: "She opens her notebook.", ar: null },
      { en: "They walk into the classroom.", ar: null },
      { en: "We practice together every day.", ar: null },
    ],
  },
  {
    id: 3,
    titleEn: "Prepositions (time in/on/at, place, general)",
    titleAr: null,
    formula: "at + clock time · on + day · in + month/room",
    usage:
      "Use at for exact times, on for days and surfaces, and in for enclosed spaces or months.",
    examples: [
      { en: "Class begins at eight o'clock.", ar: null },
      { en: "We meet on Monday morning.", ar: null },
      { en: "The books are in the bag.", ar: null },
    ],
  },
  {
    id: 4,
    titleEn: "Singular and plural",
    titleAr: null,
    formula: "book -> books · story -> stories · child -> children",
    usage: "Add -s or -es for regular plurals, and change -y after a consonant to -ies.",
    examples: [
      { en: "One student asks a question.", ar: null },
      { en: "Two students share three books.", ar: null },
    ],
  },
  {
    id: 5,
    titleEn: "a / an / the",
    titleAr: null,
    formula: "a + consonant sound · an + vowel sound · the + known item",
    usage:
      "Use a or an for any single unspecific item, and the when both speaker and listener know which one.",
    examples: [
      { en: "I carry a red notebook and an apple.", ar: null },
      { en: "The teacher writes on the board.", ar: null },
    ],
  },
  {
    id: 6,
    titleEn: "Adjectives",
    titleAr: null,
    formula: "Adjective + Noun  OR  Be + Adjective",
    usage: "Describe nouns directly before the noun or right after linking verbs like be.",
    examples: [
      { en: "She tells a short story.", ar: null },
      { en: "The hallway is bright.", ar: null },
    ],
  },
  {
    id: 7,
    titleEn: "Adverbs",
    titleAr: null,
    formula: "Verb + Adverb (-ly)",
    usage: "Describe how, when, or how often an action happens.",
    examples: [
      { en: "He speaks slowly and clearly.", ar: null },
      { en: "We always review yesterday's words.", ar: null },
    ],
  },
  {
    id: 8,
    titleEn: "Sentence structure",
    titleAr: null,
    formula: "Subject + Verb + Object (+ Place + Time)",
    usage:
      "Keep English word order natural: put who does the action, then the verb, then the object.",
    examples: [
      { en: "Sam reads a book in the library every morning.", ar: null },
      { en: "Our class finishes the lesson at noon.", ar: null },
    ],
  },
  {
    id: 9,
    titleEn: "Present simple",
    titleAr: null,
    formula: "I/You/We/They + base verb · He/She/It + verb-s",
    usage: "Express daily habits, routines, and general truths.",
    examples: [
      { en: "I live in a small town.", ar: null },
      { en: "My teacher reads aloud every day.", ar: null },
    ],
  },
  {
    id: 10,
    titleEn: "Past simple",
    titleAr: null,
    formula: "Subject + verb-ed (or irregular past form)",
    usage: "Talk about finished events at a clear time in the past.",
    examples: [
      { en: "Yesterday I arrived early for my first class.", ar: null },
      { en: "We talked about the story after lunch.", ar: null },
    ],
  },
  {
    id: 11,
    titleEn: "Future simple",
    titleAr: null,
    formula: "Subject + will + base verb",
    usage: "State decisions made now, promises, or predictions about tomorrow.",
    examples: [
      { en: "I will practice ten words tonight.", ar: null },
      { en: "We will read part two tomorrow.", ar: null },
    ],
  },
  {
    id: 12,
    titleEn: "Present continuous",
    titleAr: null,
    formula: "Subject + am/is/are + verb-ing",
    usage: "Describe actions happening right now at this moment.",
    examples: [
      { en: "The teacher is writing on the board.", ar: null },
      { en: "We are listening to the recording now.", ar: null },
    ],
  },
  {
    id: 13,
    titleEn: "Past continuous",
    titleAr: null,
    formula: "Subject + was/were + verb-ing",
    usage: "Describe an ongoing action in the past, often when another event happened.",
    examples: [
      { en: "I was reading my notes when the bell rang.", ar: null },
      { en: "They were sitting by the window.", ar: null },
    ],
  },
  {
    id: 14,
    titleEn: "Future continuous",
    titleAr: null,
    formula: "Subject + will be + verb-ing",
    usage: "Describe an action that will be in progress at a future time.",
    examples: [
      { en: "At nine tomorrow, we will be practicing speaking.", ar: null },
      { en: "She will be reading chapter two this evening.", ar: null },
    ],
  },
  {
    id: 15,
    titleEn: "Helping verbs (be, do, have)",
    titleAr: null,
    formula: "do/does/did + base · am/is/are + -ing · have/has + past participle",
    usage:
      "Use helping verbs to form negatives, questions, continuous tenses, and completed actions.",
    examples: [
      { en: "Do you understand the main idea?", ar: null },
      { en: "She has learned twelve new words today.", ar: null },
    ],
  },
  {
    id: 16,
    titleEn: "Question words",
    titleAr: null,
    formula: "Who / What / Where / When / Why / How + helping verb + Subject",
    usage:
      "Choose the matching question word to ask for people, things, places, times, or reasons.",
    examples: [
      { en: "Where do you study after class?", ar: null },
      { en: "Why did Sam smile at the end?", ar: null },
    ],
  },
  {
    id: 17,
    titleEn: "Making questions",
    titleAr: null,
    formula: "Am/Is/Are + Subject ... ?  OR  Do/Does/Did + Subject + base verb?",
    usage: "Invert be or place do/does/did before the subject to turn a statement into a question.",
    examples: [
      { en: "Is the classroom quiet today?", ar: null },
      { en: "Did you finish the short story?", ar: null },
    ],
  },
];
