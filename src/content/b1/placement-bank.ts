import { A2_STAGE_PLACEMENT_ITEMS, A2_PLACEMENT_STAGE_TAG_BY_ID } from "@/content/a2/placement-bank";
import { placementItemSchema, type PlacementItem } from "@/services/learningPath.schemas";

export type B1StagePlacementItem = PlacementItem & {
  targetStage: `B1-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
};

const B1_STAGE_MAPPED_RAW: B1StagePlacementItem[] = [
  // B1-1 Present Perfect vs Past Simple
  {
    id: "pl-b1-s1-1",
    targetStage: "B1-1",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Our studio team ___ three clear lessons since Monday morning.",
    audioRef: null,
    options: ["has recorded", "recorded ago", "is record"],
    answer: "has recorded",
  },
  {
    id: "pl-b1-s1-2",
    targetStage: "B1-1",
    skill: "vocabulary",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "We delivered the printed project before Friday's final ___.",
    audioRef: null,
    options: ["deadline", "childhood", "darkness"],
    answer: "deadline",
  },

  // B1-2 Used to and Past Habits
  {
    id: "pl-b1-s2-1",
    targetStage: "B1-2",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Years ago, commuters ___ take the narrow coastal tram every day.",
    audioRef: null,
    options: ["used to", "use to", "are used"],
    answer: "used to",
  },
  {
    id: "pl-b1-s2-2",
    targetStage: "B1-2",
    skill: "reading",
    cefrBand: "B1",
    type: "reading_mcq",
    passage: "I didn't use to commute by bicycle, yet nowadays I prefer riding along quiet park lanes.",
    stimulus: "How does the writer travel nowadays?",
    audioRef: null,
    options: ["By bicycle along quiet lanes", "By fast airplane", "Only by taxi"],
    answer: "By bicycle along quiet lanes",
  },

  // B1-3 Conditionals 0 and 1
  {
    id: "pl-b1-s3-1",
    targetStage: "B1-3",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "If you leave your phone on all night without charging, the battery ___ empty.",
    audioRef: null,
    options: ["runs", "would ran", "had run"],
    answer: "runs",
  },
  {
    id: "pl-b1-s3-2",
    targetStage: "B1-3",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Unless we save a backup copy tonight, we ___ lose our notes.",
    audioRef: null,
    options: ["might", "did", "were"],
    answer: "might",
  },

  // B1-4 Conditionals 2
  {
    id: "pl-b1-s4-1",
    targetStage: "B1-4",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Polite advice: 'If I ___ you, I would volunteer at the quiet library.'",
    audioRef: null,
    options: ["were", "am", "will be"],
    answer: "were",
  },
  {
    id: "pl-b1-s4-2",
    targetStage: "B1-4",
    skill: "vocabulary",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "With a small public ___, our neighborhood could build a reading garden.",
    audioRef: null,
    options: ["grant", "traffic", "darkness"],
    answer: "grant",
  },

  // B1-5 Passive Voice
  {
    id: "pl-b1-s5-1",
    targetStage: "B1-5",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Every wooden notebook cover ___ carefully inspected before delivery.",
    audioRef: null,
    options: ["is", "are", "were"],
    answer: "is",
  },
  {
    id: "pl-b1-s5-2",
    targetStage: "B1-5",
    skill: "listening",
    cefrBand: "B1",
    type: "listening_mcq",
    stimulus: "Public notice: The broken studio microphone was repaired yesterday, so Friday's radio show will broadcast at eight.",
    audioRef: null,
    options: ["Microphone fixed for Friday's broadcast", "Factory closed forever", "Train tickets doubled"],
    answer: "Microphone fixed for Friday's broadcast",
  },

  // B1-6 Reported Speech
  {
    id: "pl-b1-s6-1",
    targetStage: "B1-6",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Our coach asked ___ the afternoon audience had arrived earlier.",
    audioRef: null,
    options: ["whether", "did", "whom"],
    answer: "whether",
  },
  {
    id: "pl-b1-s6-2",
    targetStage: "B1-6",
    skill: "grammar",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Nadia ___ us that every printed summary was accurate.",
    audioRef: null,
    options: ["told", "said", "replied me"],
    answer: "told",
  },

  // B1-7 Word Families II
  {
    id: "pl-b1-s7-1",
    targetStage: "B1-7",
    skill: "vocabulary",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Walk ___ across wet stairs and speak softly inside the library.",
    audioRef: null,
    options: ["safely", "safeness", "unsafe"],
    answer: "safely",
  },
  {
    id: "pl-b1-s7-2",
    targetStage: "B1-7",
    skill: "vocabulary",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "After calm talks, both teams signed a fair neighborhood ___.",
    audioRef: null,
    options: ["agreement", "agreeness", "disagree"],
    answer: "agreement",
  },

  // B1-8 Review & Mini Project
  {
    id: "pl-b1-s8-1",
    targetStage: "B1-8",
    skill: "reading",
    cefrBand: "B1",
    type: "reading_mcq",
    passage: "Dear Manager, I recommend extending evening hours because full-time commuters need quiet study space. Sincerely, Tariq.",
    stimulus: "Why does Tariq recommend longer evening hours?",
    audioRef: null,
    options: ["Full-time commuters need quiet study space", "He wants loud concerts nightly", "The building has no windows"],
    answer: "Full-time commuters need quiet study space",
  },
  {
    id: "pl-b1-s8-2",
    targetStage: "B1-8",
    skill: "vocabulary",
    cefrBand: "B1",
    type: "multiple_choice",
    stimulus: "Which closing word politely ends a community opinion email before your name?",
    audioRef: null,
    options: ["Sincerely", "Unsafe", "Anymore"],
    answer: "Sincerely",
  },
];

export const B1_STAGE_PLACEMENT_ITEMS: readonly B1StagePlacementItem[] = B1_STAGE_MAPPED_RAW.map(
  (item) => ({
    ...placementItemSchema.parse(item),
    targetStage: item.targetStage,
  }),
);

export const B1_PLACEMENT_STAGE_TAG_BY_ID: Record<string, string> = {
  ...A2_PLACEMENT_STAGE_TAG_BY_ID,
  ...Object.fromEntries(B1_STAGE_PLACEMENT_ITEMS.map((item) => [item.id, item.targetStage])),
};

export { A2_STAGE_PLACEMENT_ITEMS };
