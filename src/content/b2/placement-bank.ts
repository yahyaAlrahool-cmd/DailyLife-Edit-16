import { A1_STAGE_PLACEMENT_ITEMS } from "@/content/a1/placement-bank";
import { A2_STAGE_PLACEMENT_ITEMS } from "@/content/a2/placement-bank";
import {
  B1_PLACEMENT_STAGE_TAG_BY_ID,
  B1_STAGE_PLACEMENT_ITEMS,
} from "@/content/b1/placement-bank";
import { MOCK_PLACEMENT_BANK } from "@/lib/path-mock";
import { placementItemSchema, type PlacementItem } from "@/services/learningPath.schemas";

export type B2StagePlacementItem = PlacementItem & {
  targetStage: `B2-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
};

const B2_STAGE_MAPPED_RAW: B2StagePlacementItem[] = [
  // B2-1 Conditionals 3 and Mixed
  {
    id: "pl-b2-s1-1",
    targetStage: "B2-1",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "If she had saved a backup yesterday, our files ___ safe right now.",
    audioRef: null,
    options: ["would be", "would have been", "will be"],
    answer: "would be",
  },
  {
    id: "pl-b2-s1-2",
    targetStage: "B2-1",
    skill: "vocabulary",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Looking back calmly with ___, forgetting an umbrella was an avoidable slip.",
    audioRef: null,
    options: ["hindsight", "forecast", "estimate"],
    answer: "hindsight",
  },

  // B2-2 Advanced Passive & Causatives
  {
    id: "pl-b2-s2-1",
    targetStage: "B2-2",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "We arranged to have all studio microphones ___ by a technician.",
    audioRef: null,
    options: ["calibrated", "calibrate", "calibrating"],
    answer: "calibrated",
  },
  {
    id: "pl-b2-s2-2",
    targetStage: "B2-2",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Right now, our second study hall roof is ___ renovated quietly.",
    audioRef: null,
    options: ["being", "been", "be"],
    answer: "being",
  },

  // B2-3 Relative Clauses
  {
    id: "pl-b2-s3-1",
    targetStage: "B2-3",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Harbor Hall, ___ opened in 1924, hosts Saturday book circles.",
    audioRef: null,
    options: ["which", "that", "whose"],
    answer: "which",
  },
  {
    id: "pl-b2-s3-2",
    targetStage: "B2-3",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "She thanked the mentor ___ precise index notes saved rare letters.",
    audioRef: null,
    options: ["whose", "who", "where"],
    answer: "whose",
  },

  // B2-4 Modals of Deduction & Speculation
  {
    id: "pl-b2-s4-1",
    targetStage: "B2-4",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Tariq's bicycle is still chained outside, so he ___ have cycled home.",
    audioRef: null,
    options: ["can't", "mustn't", "shouldn't"],
    answer: "can't",
  },
  {
    id: "pl-b2-s4-2",
    targetStage: "B2-4",
    skill: "reading",
    cefrBand: "B2",
    type: "reading_mcq",
    passage: "Wet umbrella drops sit beside the locked door, and two mugs feel warm on the table.",
    stimulus: "What logical deduction follows from the warm mugs?",
    audioRef: null,
    options: ["Someone must have left recently.", "Nobody entered all month.", "Rain broke the door."],
    answer: "Someone must have left recently.",
  },

  // B2-5 Linking & Discourse
  {
    id: "pl-b2-s5-1",
    targetStage: "B2-5",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "___ heavy afternoon wind, thirty neighbors attended the harbor book swap.",
    audioRef: null,
    options: ["Despite", "Although", "Whereas"],
    answer: "Despite",
  },
  {
    id: "pl-b2-s5-2",
    targetStage: "B2-5",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Morning study suits early risers, ___ evening sessions fit daytime workers.",
    audioRef: null,
    options: ["whereas", "despite", "consequently"],
    answer: "whereas",
  },

  // B2-6 Collocations & Phrasal Verbs
  {
    id: "pl-b2-s6-1",
    targetStage: "B2-6",
    skill: "vocabulary",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Let's ___ a clear decision today instead of putting edits off.",
    audioRef: null,
    options: ["make", "do", "carry"],
    answer: "make",
  },
  {
    id: "pl-b2-s6-2",
    targetStage: "B2-6",
    skill: "vocabulary",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "During Monday's meeting, Salma ___ up the Friday workshop overlap.",
    audioRef: null,
    options: ["brought", "turned", "figured"],
    answer: "brought",
  },

  // B2-7 Formal vs Informal Register
  {
    id: "pl-b2-s7-1",
    targetStage: "B2-7",
    skill: "vocabulary",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Formal email opener: 'I am writing to ___ whether Friday is suitable.'",
    audioRef: null,
    options: ["inquire", "chat", "grab"],
    answer: "inquire",
  },
  {
    id: "pl-b2-s7-2",
    targetStage: "B2-7",
    skill: "grammar",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Polite indirect question: 'Could you kindly clarify where the archive ___?'",
    audioRef: null,
    options: ["sits", "does sit", "sitting"],
    answer: "sits",
  },

  // B2-8 Review & Mini Project (Short Essay)
  {
    id: "pl-b2-s8-1",
    targetStage: "B2-8",
    skill: "reading",
    cefrBand: "B2",
    type: "reading_mcq",
    passage: "Whereas weekend cramming raises stress, consistent daily practice builds deeper longterm memory despite tight workweeks.",
    stimulus: "What is the essay writer's core thesis?",
    audioRef: null,
    options: ["Consistent daily practice outlasts weekend cramming", "Cramming prevents memory stress", "Adults should only study Sundays"],
    answer: "Consistent daily practice outlasts weekend cramming",
  },
  {
    id: "pl-b2-s8-2",
    targetStage: "B2-8",
    skill: "vocabulary",
    cefrBand: "B2",
    type: "multiple_choice",
    stimulus: "Before finalizing your essay conclusion, carefully weigh every practical ___.",
    audioRef: null,
    options: ["tradeoff", "oversight", "darkness"],
    answer: "tradeoff",
  },
];

export const B2_STAGE_PLACEMENT_ITEMS: readonly B2StagePlacementItem[] = B2_STAGE_MAPPED_RAW.map(
  (item) => ({
    ...placementItemSchema.parse(item),
    targetStage: item.targetStage,
  }),
);

export const B_PLACEMENT_STAGE_TAG_BY_ID: Record<string, string> = {
  ...B1_PLACEMENT_STAGE_TAG_BY_ID,
  ...Object.fromEntries(B2_STAGE_PLACEMENT_ITEMS.map((item) => [item.id, item.targetStage])),
};

/**
 * Full adaptive placement bank covering pre-A1, A1-1..A1-8, A2-1..A2-8, B1-1..B1-8, B2-1..B2-8, and B2+ ceiling.
 */
export const B_EXTENDED_PLACEMENT_BANK: PlacementItem[] = [
  ...MOCK_PLACEMENT_BANK.filter(
    (item) =>
      item.cefrBand !== "A1" &&
      item.cefrBand !== "A2" &&
      item.cefrBand !== "B1" &&
      item.cefrBand !== "B2",
  ),
  ...A1_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...A2_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...B1_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...B2_STAGE_PLACEMENT_ITEMS.map(({ targetStage: _ignored, ...rest }) => rest),
  ...MOCK_PLACEMENT_BANK.filter((item) => item.cefrBand === "B2+"),
];
