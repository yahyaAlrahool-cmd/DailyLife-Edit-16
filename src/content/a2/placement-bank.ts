import { A1_STAGE_PLACEMENT_ITEMS, PLACEMENT_STAGE_TAG_BY_ID } from "@/content/a1/placement-bank";
import { MOCK_PLACEMENT_BANK } from "@/lib/path-mock";
import { placementItemSchema, type PlacementItem } from "@/services/learningPath.schemas";

export type A2StagePlacementItem = PlacementItem & {
  targetStage: `A2-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
};

const A2_STAGE_MAPPED_RAW: A2StagePlacementItem[] = [
  // A2-1 Past Simple (regular)
  {
    id: "pl-a2-s1-1",
    targetStage: "A2-1",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Yesterday evening we ___ at the small cafe near the park.",
    audioRef: null,
    options: ["arrived", "arrive", "arriving"],
    answer: "arrived",
  },
  {
    id: "pl-a2-s1-2",
    targetStage: "A2-1",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Did you ___ your homework before dinner last night?",
    audioRef: null,
    options: ["check", "checked", "checking"],
    answer: "check",
  },

  // A2-2 Past Simple (irregular) and time words
  {
    id: "pl-a2-s2-1",
    targetStage: "A2-2",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Two weeks ago, I ___ a blue train ticket in my old coat.",
    audioRef: null,
    options: ["found", "finded", "find"],
    answer: "found",
  },
  {
    id: "pl-a2-s2-2",
    targetStage: "A2-2",
    skill: "reading",
    cefrBand: "A2",
    type: "reading_mcq",
    passage: "Last month Tariq lost his red wallet, but a neighbor brought it back an hour later.",
    stimulus: "Who returned Tariq's wallet?",
    audioRef: null,
    options: ["A neighbor", "His teacher", "A driver"],
    answer: "A neighbor",
  },

  // A2-3 Comparatives and Superlatives
  {
    id: "pl-a2-s3-1",
    targetStage: "A2-3",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "The express train is ___ than the morning city bus.",
    audioRef: null,
    options: ["faster", "more fast", "fastest"],
    answer: "faster",
  },
  {
    id: "pl-a2-s3-2",
    targetStage: "A2-3",
    skill: "vocabulary",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Which shop has the lowest prices? It is the ___ store in town.",
    audioRef: null,
    options: ["cheapest", "heaviest", "brightest"],
    answer: "cheapest",
  },

  // A2-4 Future: will and going to
  {
    id: "pl-a2-s4-1",
    targetStage: "A2-4",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Quick promise when the phone rings: 'Don't move, I ___ answer it!'",
    audioRef: null,
    options: ["will", "am going", "did"],
    answer: "will",
  },
  {
    id: "pl-a2-s4-2",
    targetStage: "A2-4",
    skill: "listening",
    cefrBand: "A2",
    type: "listening_mcq",
    stimulus: "We are going to invite four guests for dinner, so bring an umbrella because it looks cloudy.",
    audioRef: null,
    options: ["Preparing dinner for guests", "Catching an early flight", "Buying office desks"],
    answer: "Preparing dinner for guests",
  },

  // A2-5 Modals: should, must, have to
  {
    id: "pl-a2-s5-1",
    targetStage: "A2-5",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "The museum is free on Fridays, so you ___ buy a ticket.",
    audioRef: null,
    options: ["don't have to", "mustn't", "shouldn't"],
    answer: "don't have to",
  },
  {
    id: "pl-a2-s5-2",
    targetStage: "A2-5",
    skill: "vocabulary",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "You look tired today. Here is warm ___: rest early tonight.",
    audioRef: null,
    options: ["advice", "passport", "crosswalk"],
    answer: "advice",
  },

  // A2-6 Word Families I
  {
    id: "pl-a2-s6-1",
    targetStage: "A2-6",
    skill: "vocabulary",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Someone who gives clear help to a friend is very ___.",
    audioRef: null,
    options: ["helpful", "helpless", "careless"],
    answer: "helpful",
  },
  {
    id: "pl-a2-s6-2",
    targetStage: "A2-6",
    skill: "reading",
    cefrBand: "A2",
    type: "reading_mcq",
    passage: "Every worker in the clean studio checked the readable notes before leaving.",
    stimulus: "Which adjective describes the notes in the studio?",
    audioRef: null,
    options: ["Readable", "Careless", "Hopeless"],
    answer: "Readable",
  },

  // A2-7 Quantifiers & Present Perfect Intro
  {
    id: "pl-a2-s7-1",
    targetStage: "A2-7",
    skill: "grammar",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Have you ___ tasted fresh figs from the market?",
    audioRef: null,
    options: ["ever", "ago", "yet"],
    answer: "ever",
  },
  {
    id: "pl-a2-s7-2",
    targetStage: "A2-7",
    skill: "vocabulary",
    cefrBand: "A2",
    type: "multiple_choice",
    stimulus: "Only two or three apples are left: we have a ___ apples in the basket.",
    audioRef: null,
    options: ["few", "little", "much"],
    answer: "few",
  },

  // A2-8 Review & Mini Project
  {
    id: "pl-a2-s8-1",
    targetStage: "A2-8",
    skill: "listening",
    cefrBand: "A2",
    type: "listening_mcq",
    stimulus: "Have you checked the hotel booking yet? We should pack our backpacks before the morning route.",
    audioRef: null,
    options: ["Finalizing a travel plan", "Ordering hot soup", "Learning alphabet letters"],
    answer: "Finalizing a travel plan",
  },
  {
    id: "pl-a2-s8-2",
    targetStage: "A2-8",
    skill: "reading",
    cefrBand: "A2",
    type: "reading_mcq",
    passage: "Last week we booked a quiet hotel near the station. Tonight we must confirm the return schedule.",
    stimulus: "What must they confirm tonight?",
    audioRef: null,
    options: ["The return schedule", "The museum price", "A kitchen chair"],
    answer: "The return schedule",
  },
];

export const A2_STAGE_PLACEMENT_ITEMS: readonly A2StagePlacementItem[] = A2_STAGE_MAPPED_RAW.map(
  (item) => ({
    ...placementItemSchema.parse(item),
    targetStage: item.targetStage,
  }),
);

export const A2_PLACEMENT_STAGE_TAG_BY_ID: Record<string, string> = {
  ...PLACEMENT_STAGE_TAG_BY_ID,
  ...Object.fromEntries(A2_STAGE_PLACEMENT_ITEMS.map((item) => [item.id, item.targetStage])),
};

/**
 * Full adaptive placement bank covering pre-A1, A1-1..A1-8, A2-1..A2-8, and B1..B2+.
 */
export const A2_EXTENDED_PLACEMENT_BANK: PlacementItem[] = [
  ...MOCK_PLACEMENT_BANK.filter((item) => item.cefrBand !== "A1" && item.cefrBand !== "A2"),
  ...A1_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...A2_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...MOCK_PLACEMENT_BANK.filter((item) => item.cefrBand === "A1" || item.cefrBand === "A2"),
];
