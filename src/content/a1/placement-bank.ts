import { MOCK_PLACEMENT_BANK } from "@/lib/path-mock";
import { placementItemSchema, type PlacementItem } from "@/services/learningPath.schemas";

export type A1StagePlacementItem = PlacementItem & {
  targetStage: `A1-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
};

const A1_STAGE_MAPPED_RAW: A1StagePlacementItem[] = [
  // A1-1 Everyday Needs
  {
    id: "pl-a1-s1-1",
    targetStage: "A1-1",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "Polite request in a bakery: '___ I have warm bread, please?'",
    audioRef: null,
    options: ["Can", "Am", "Are"],
    answer: "Can",
  },
  {
    id: "pl-a1-s1-2",
    targetStage: "A1-1",
    skill: "vocabulary",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "You ask 'What is the ___ of this notebook?' before you pay.",
    audioRef: null,
    options: ["price", "water", "quiet"],
    answer: "price",
  },

  // A1-2 Me and My Family
  {
    id: "pl-a1-s2-1",
    targetStage: "A1-2",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "This is my sister. ___ name is Nadia.",
    audioRef: null,
    options: ["Her", "His", "My"],
    answer: "Her",
  },
  {
    id: "pl-a1-s2-2",
    targetStage: "A1-2",
    skill: "listening",
    cefrBand: "A1",
    type: "listening_mcq",
    stimulus: "Hello, my name is Tariq and this is my brother Sami.",
    audioRef: null,
    options: ["Introducing family", "Asking for directions", "Buying apples"],
    answer: "Introducing family",
  },

  // A1-3 Daily Routines
  {
    id: "pl-a1-s3-1",
    targetStage: "A1-3",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "My mother ___ at six o'clock every morning.",
    audioRef: null,
    options: ["wakes up", "wake up", "waking up"],
    answer: "wakes up",
  },
  {
    id: "pl-a1-s3-2",
    targetStage: "A1-3",
    skill: "reading",
    cefrBand: "A1",
    type: "reading_mcq",
    passage: "Omar always studies English in the evening and sleeps at ten.",
    stimulus: "When does Omar study English?",
    audioRef: null,
    options: ["In the evening", "At ten", "In the morning"],
    answer: "In the evening",
  },

  // A1-4 Home and Places
  {
    id: "pl-a1-s4-1",
    targetStage: "A1-4",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "There ___ two chairs and a clean table in our kitchen.",
    audioRef: null,
    options: ["are", "is", "am"],
    answer: "are",
  },
  {
    id: "pl-a1-s4-2",
    targetStage: "A1-4",
    skill: "vocabulary",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "We sleep on a soft ___ in the bedroom.",
    audioRef: null,
    options: ["bed", "street", "shop"],
    answer: "bed",
  },

  // A1-5 Food and Shopping
  {
    id: "pl-a1-s5-1",
    targetStage: "A1-5",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "How ___ sugar do you put in your coffee?",
    audioRef: null,
    options: ["much", "many", "any"],
    answer: "much",
  },
  {
    id: "pl-a1-s5-2",
    targetStage: "A1-5",
    skill: "reading",
    cefrBand: "A1",
    type: "reading_mcq",
    passage: "Nadia buys six fresh eggs and a cold bottle of juice.",
    stimulus: "How many eggs does Nadia buy?",
    audioRef: null,
    options: ["Six", "One", "Three"],
    answer: "Six",
  },

  // A1-6 Likes and Abilities
  {
    id: "pl-a1-s6-1",
    targetStage: "A1-6",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "My sister likes music, and she ___ sing well.",
    audioRef: null,
    options: ["can", "cans", "can to"],
    answer: "can",
  },
  {
    id: "pl-a1-s6-2",
    targetStage: "A1-6",
    skill: "vocabulary",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "Opposite of 'difficult': This word game is ___.",
    audioRef: null,
    options: ["easy", "busy", "cheap"],
    answer: "easy",
  },

  // A1-7 Getting Around
  {
    id: "pl-a1-s7-1",
    targetStage: "A1-7",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "Directions: ___ straight, then turn right at the bus stop.",
    audioRef: null,
    options: ["Go", "Goes", "Going"],
    answer: "Go",
  },
  {
    id: "pl-a1-s7-2",
    targetStage: "A1-7",
    skill: "listening",
    cefrBand: "A1",
    type: "listening_mcq",
    stimulus: "Turn left near the park and wait at the train station.",
    audioRef: null,
    options: ["Giving street directions", "Cooking rice", "Naming family"],
    answer: "Giving street directions",
  },

  // A1-8 Now and Plans
  {
    id: "pl-a1-s8-1",
    targetStage: "A1-8",
    skill: "grammar",
    cefrBand: "A1",
    type: "multiple_choice",
    stimulus: "Tomorrow morning we are going to ___ our uncle in the city.",
    audioRef: null,
    options: ["visit", "visiting", "visited"],
    answer: "visit",
  },
  {
    id: "pl-a1-s8-2",
    targetStage: "A1-8",
    skill: "reading",
    cefrBand: "A1",
    type: "reading_mcq",
    passage: "Right now Sami is finishing his notes. Tomorrow is going to be sunny.",
    stimulus: "What is Sami doing right now?",
    audioRef: null,
    options: ["Finishing his notes", "Taking a train", "Buying cheese"],
    answer: "Finishing his notes",
  },
];

export const A1_STAGE_PLACEMENT_ITEMS: readonly A1StagePlacementItem[] = A1_STAGE_MAPPED_RAW.map(
  (item) => ({
    ...placementItemSchema.parse(item),
    targetStage: item.targetStage,
  }),
);

export const PLACEMENT_STAGE_TAG_BY_ID: Record<string, `A1-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`> =
  Object.fromEntries(A1_STAGE_PLACEMENT_ITEMS.map((item) => [item.id, item.targetStage]));

/**
 * Full placement bank combining pre-A1 foundations, all 8 A1 stage checkpoints,
 * and A2..B2+ items from MOCK_PLACEMENT_BANK.
 */
export const A1_EXTENDED_PLACEMENT_BANK: PlacementItem[] = [
  ...MOCK_PLACEMENT_BANK.filter((item) => item.cefrBand !== "A1"),
  ...A1_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...MOCK_PLACEMENT_BANK.filter((item) => item.cefrBand === "A1"),
];
