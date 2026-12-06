import { evaluateStageTestPass, type LearningPathState } from "@/services/learningPath";
import type { PathLevel, StageDefinition } from "@/services/learningPath.schemas";

export const PATH_LEVELS: readonly PathLevel[] = ["A1", "A2", "B1", "B2"];

export type StageIconKind =
  | "requests"
  | "clock"
  | "home"
  | "compass"
  | "layers"
  | "book"
  | "briefcase"
  | "map"
  | "message"
  | "file"
  | "wrench"
  | "mic"
  | "scale"
  | "sliders"
  | "headphones"
  | "award";

export type StageTileState = "locked" | "available" | "in_progress" | "completed";

export type StageGridTile = {
  id: string;
  level: PathLevel;
  numberLabel: string;
  shortTitle: string;
  description: string;
  icon: StageIconKind;
  state: StageTileState;
  isCurrent: boolean;
  isFirstTouch: boolean;
  completedUnits: number;
  totalUnits: number;
  passPct: number | null;
  lockReason: string | null;
  hasPlayableStage: boolean;
};

export type LevelCatalogSummary = {
  level: PathLevel;
  label: string;
  subtitle: string;
  unlocked: boolean;
  lockReason: string | null;
  tiles: StageGridTile[];
};

const LEVEL_ORDER: Record<PathLevel, number> = {
  A1: 0,
  A2: 1,
  B1: 2,
  B2: 3,
};

type StageCatalogItem = {
  id: string;
  level: PathLevel;
  numberLabel: string;
  shortTitle: string;
  description: string;
  icon: StageIconKind;
  defaultTotalUnits: number;
  prerequisiteLabel: string;
};

const LEVEL_META: Record<
  PathLevel,
  { label: string; subtitle: string; unlockAfter: string | null }
> = {
  A1: { label: "A1", subtitle: "Foundations & everyday survival", unlockAfter: null },
  A2: {
    label: "A2",
    subtitle: "Routines, past stories & word families",
    unlockAfter: "Complete A1 first",
  },
  B1: {
    label: "B1",
    subtitle: "Opinions, summaries & work calls",
    unlockAfter: "Complete A2 first",
  },
  B2: { label: "B2", subtitle: "Nuance, arguments & fluency", unlockAfter: "Complete B1 first" },
};

const STAGE_CATALOG: readonly StageCatalogItem[] = [
  // A1 (8 playable stages)
  {
    id: "A1-1",
    level: "A1",
    numberLabel: "01",
    shortTitle: "Everyday Needs",
    description: "Polite requests, want/need/have, 16 core words, market story & stage check.",
    icon: "requests",
    defaultTotalUnits: 13,
    prerequisiteLabel: "",
  },
  {
    id: "A1-2",
    level: "A1",
    numberLabel: "02",
    shortTitle: "Me and My Family",
    description: "Verb be, possessives, introductions, family words & story.",
    icon: "book",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 01 first",
  },
  {
    id: "A1-3",
    level: "A1",
    numberLabel: "03",
    shortTitle: "Daily Routines",
    description: "Present simple habits, telling time, days of the week & schedule story.",
    icon: "clock",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 02 first",
  },
  {
    id: "A1-4",
    level: "A1",
    numberLabel: "04",
    shortTitle: "Home and Places",
    description: "There is/are, prepositions of place, rooms & neighborhood places.",
    icon: "home",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 03 first",
  },
  {
    id: "A1-5",
    level: "A1",
    numberLabel: "05",
    shortTitle: "Food and Shopping",
    description: "Countable/uncountable nouns, How much/many, some/any & grocery prices.",
    icon: "layers",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 04 first",
  },
  {
    id: "A1-6",
    level: "A1",
    numberLabel: "06",
    shortTitle: "Likes and Abilities",
    description: "like/love/don't like, can/can't abilities, hobbies & community story.",
    icon: "mic",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 05 first",
  },
  {
    id: "A1-7",
    level: "A1",
    numberLabel: "07",
    shortTitle: "Getting Around",
    description: "Directions (Go straight, Turn left/right) and transport with by/on.",
    icon: "map",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 06 first",
  },
  {
    id: "A1-8",
    level: "A1",
    numberLabel: "08",
    shortTitle: "Now and Plans",
    description: "Present continuous (-ing), going to for plans & A1 finale check.",
    icon: "compass",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 07 first",
  },
  // A2 (8 playable stages)
  {
    id: "A2-1",
    level: "A2",
    numberLabel: "01",
    shortTitle: "Past Simple (regular)",
    description: "Completed yesterday actions with -ed verbs, didn't + base, and Did you...?",
    icon: "clock",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Complete A1 first",
  },
  {
    id: "A2-2",
    level: "A2",
    numberLabel: "02",
    shortTitle: "Past Simple (irregular)",
    description: "High-frequency irregular past verbs (went, saw, found, bought) and time words.",
    icon: "book",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 01 first",
  },
  {
    id: "A2-3",
    level: "A2",
    numberLabel: "03",
    shortTitle: "Comparatives & Superlatives",
    description: "Comparing prices, transport, and quality with -er/more and -est/most.",
    icon: "scale",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 02 first",
  },
  {
    id: "A2-4",
    level: "A2",
    numberLabel: "04",
    shortTitle: "Future: will & going to",
    description: "Planned dinner intentions (going to) vs quick promises and weather (will).",
    icon: "compass",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 03 first",
  },
  {
    id: "A2-5",
    level: "A2",
    numberLabel: "05",
    shortTitle: "Modals: should, must, have to",
    description: "Practical health advice, public signs, and required vs optional duties.",
    icon: "briefcase",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 04 first",
  },
  {
    id: "A2-6",
    level: "A2",
    numberLabel: "06",
    shortTitle: "Word Families I",
    description: "Affix families (-able, -er, -ful, -less) verified against an approved dictionary.",
    icon: "layers",
    defaultTotalUnits: 14,
    prerequisiteLabel: "Pass stage 05 first",
  },
  {
    id: "A2-7",
    level: "A2",
    numberLabel: "07",
    shortTitle: "Quantifiers & Present Perfect",
    description: "Count/non-count quantifiers and sharing life experiences with Have you ever...?",
    icon: "message",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 06 first",
  },
  {
    id: "A2-8",
    level: "A2",
    numberLabel: "08",
    shortTitle: "Review & Mini Project",
    description: "A2 capstone travel plan integrating past stories, comparisons, modals, and plans.",
    icon: "map",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 07 first",
  },
  // B1 (8 playable stages)
  {
    id: "B1-1",
    level: "B1",
    numberLabel: "01",
    shortTitle: "Present Perfect vs Past Simple",
    description: "Unfinished past periods (since, recently) vs closed past timestamps & project updates.",
    icon: "clock",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Complete A2 first",
  },
  {
    id: "B1-2",
    level: "B1",
    numberLabel: "02",
    shortTitle: "Used to & Past Habits",
    description: "Describing former routines and changing neighborhoods with used to and didn't use to.",
    icon: "book",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 01 first",
  },
  {
    id: "B1-3",
    level: "B1",
    numberLabel: "03",
    shortTitle: "Conditionals 0 & 1",
    description: "Reliable facts, machine rules, and real future backup plans with if, when, and unless.",
    icon: "wrench",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 02 first",
  },
  {
    id: "B1-4",
    level: "B1",
    numberLabel: "04",
    shortTitle: "Conditionals 2 (Hypothetical)",
    description: "Imagining unlikely improvements and giving tactful advice with If I were you.",
    icon: "compass",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 03 first",
  },
  {
    id: "B1-5",
    level: "B1",
    numberLabel: "05",
    shortTitle: "Passive Voice",
    description: "Present and past passive forms for studio processes, packaging checks, and notices.",
    icon: "file",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 04 first",
  },
  {
    id: "B1-6",
    level: "B1",
    numberLabel: "06",
    shortTitle: "Reported Speech",
    description: "Summarizing statements, promises, and questions politely with say, tell, and whether.",
    icon: "mic",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 05 first",
  },
  {
    id: "B1-7",
    level: "B1",
    numberLabel: "07",
    shortTitle: "Word Families II",
    description: "Prefixes and suffixes (un-, re-, dis-, -ness, -ly, -ment) verified strictly by dictionary.",
    icon: "layers",
    defaultTotalUnits: 14,
    prerequisiteLabel: "Pass stage 06 first",
  },
  {
    id: "B1-8",
    level: "B1",
    numberLabel: "08",
    shortTitle: "Review & Mini Project",
    description: "B1 capstone opinion email uniting tenses, conditionals, passive, and reported speech.",
    icon: "message",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 07 first",
  },
  // B2 (8 playable stages)
  {
    id: "B2-1",
    level: "B2",
    numberLabel: "01",
    shortTitle: "Conditionals 3 & Mixed",
    description: "Evaluating unreal past choices and present consequences calmly with hindsight.",
    icon: "clock",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Complete B1 first",
  },
  {
    id: "B2-2",
    level: "B2",
    numberLabel: "02",
    shortTitle: "Advanced Passive & Causatives",
    description: "Arranging services (have/get something done), continuous/perfect, and impersonal passives.",
    icon: "wrench",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 01 first",
  },
  {
    id: "B2-3",
    level: "B2",
    numberLabel: "03",
    shortTitle: "Relative Clauses",
    description: "Defining vs non-defining clauses with accurate commas, whose, and where.",
    icon: "book",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 02 first",
  },
  {
    id: "B2-4",
    level: "B2",
    numberLabel: "04",
    shortTitle: "Modals of Deduction",
    description: "Weighing present clues and past possibilities with must, can't, might, and could have.",
    icon: "compass",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 03 first",
  },
  {
    id: "B2-5",
    level: "B2",
    numberLabel: "05",
    shortTitle: "Linking & Discourse",
    description: "Connecting contrasts and causes smoothly with despite, whereas, therefore, and moreover.",
    icon: "scale",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 04 first",
  },
  {
    id: "B2-6",
    level: "B2",
    numberLabel: "06",
    shortTitle: "Collocations & Phrasal Verbs",
    description: "Natural English partnerships (make a decision, carry out, bring up, figure out).",
    icon: "headphones",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 05 first",
  },
  {
    id: "B2-7",
    level: "B2",
    numberLabel: "07",
    shortTitle: "Formal vs Informal Register",
    description: "Adapting tone, polite inquiries, and indirect questions across real audiences.",
    icon: "sliders",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 06 first",
  },
  {
    id: "B2-8",
    level: "B2",
    numberLabel: "08",
    shortTitle: "Review & Mini Project",
    description: "B2 finale short essay uniting thesis, evidence, tradeoffs, and cohesive conclusion.",
    icon: "award",
    defaultTotalUnits: 13,
    prerequisiteLabel: "Pass stage 07 first",
  },
];

export function mapStageOrBandToPathLevel(code: string): PathLevel {
  if (code.startsWith("B2")) return "B2";
  if (code.startsWith("B1")) return "B1";
  if (code.startsWith("A2")) return "A2";
  return "A1";
}

export function resolvePlacedLevel(state: LearningPathState): PathLevel {
  if (state.placementAttempt) {
    return mapStageOrBandToPathLevel(state.placementAttempt.overallStartStage);
  }
  return mapStageOrBandToPathLevel(state.activeStageId);
}

function parseStageNumForLevel(code: string, level: PathLevel): number {
  const match = new RegExp(`^${level}-([1-8])$`).exec(code);
  return match ? Number(match[1]) : 1;
}

export function buildLevelCatalog(
  state: LearningPathState,
  liveStages: readonly StageDefinition[],
): LevelCatalogSummary[] {
  const placedLevel = resolvePlacedLevel(state);
  const activeLevel = mapStageOrBandToPathLevel(state.activeStageId);
  const liveById = new Map(liveStages.map((s) => [s.id, s]));

  const devUnlockAll = import.meta.env.DEV === true && state.devUnlockAllStages === true;

  const isPassed = (stageId: string): boolean => {
    const st = liveById.get(stageId);
    return Boolean(st && evaluateStageTestPass(state.unitScores, st).passed);
  };

  const maxUnlockedStageFor = (level: PathLevel): number => {
    if (devUnlockAll) return 8;
    const placedAbove = LEVEL_ORDER[placedLevel] > LEVEL_ORDER[level];
    const placedNum = placedAbove
      ? 8
      : state.placementAttempt && placedLevel === level
        ? parseStageNumForLevel(state.placementAttempt.overallStartStage, level)
        : 1;
    const activeAbove = LEVEL_ORDER[activeLevel] > LEVEL_ORDER[level];
    const activeNum = activeAbove
      ? 8
      : activeLevel === level
        ? parseStageNumForLevel(state.activeStageId, level)
        : 1;

    let highestPassed = 0;
    for (let n = 1; n <= 8; n++) {
      if (isPassed(`${level}-${n}`)) {
        highestPassed = n;
      } else {
        break;
      }
    }
    return Math.min(8, Math.max(1, highestPassed + 1, placedNum, activeNum));
  };

  const maxUnlockedByLevel: Record<PathLevel, number> = {
    A1: maxUnlockedStageFor("A1"),
    A2: maxUnlockedStageFor("A2"),
    B1: maxUnlockedStageFor("B1"),
    B2: maxUnlockedStageFor("B2"),
  };

  const earnedOrder = isPassed("B1-8")
    ? LEVEL_ORDER.B2
    : isPassed("A2-8")
      ? LEVEL_ORDER.B1
      : isPassed("A1-8")
        ? LEVEL_ORDER.A2
        : LEVEL_ORDER.A1;

  const maxUnlockedOrder = devUnlockAll
    ? LEVEL_ORDER.B2
    : Math.max(LEVEL_ORDER[placedLevel], LEVEL_ORDER[activeLevel], earnedOrder);

  return PATH_LEVELS.map((level) => {
    const unlocked = devUnlockAll || LEVEL_ORDER[level] <= maxUnlockedOrder;
    const meta = LEVEL_META[level];
    const items = STAGE_CATALOG.filter((item) => item.level === level);
    const maxStageForLevel = maxUnlockedByLevel[level];

    const tiles: StageGridTile[] = items.map((item) => {
      const liveStage = liveById.get(item.id);
      if (!unlocked) {
        return {
          id: item.id,
          level,
          numberLabel: item.numberLabel,
          shortTitle: item.shortTitle,
          description: item.description,
          icon: item.icon,
          state: "locked",
          isCurrent: false,
          isFirstTouch: false,
          completedUnits: 0,
          totalUnits: item.defaultTotalUnits,
          passPct: null,
          lockReason: item.numberLabel === "01" ? meta.unlockAfter : item.prerequisiteLabel,
          hasPlayableStage: Boolean(liveStage),
        };
      }

      const stageNum = parseStageNumForLevel(item.id, level);
      if (!devUnlockAll && stageNum > maxStageForLevel) {
        return {
          id: item.id,
          level,
          numberLabel: item.numberLabel,
          shortTitle: item.shortTitle,
          description: item.description,
          icon: item.icon,
          state: "locked",
          isCurrent: false,
          isFirstTouch: false,
          completedUnits: 0,
          totalUnits: item.defaultTotalUnits,
          passPct: null,
          lockReason: item.prerequisiteLabel || `Pass stage 0${stageNum - 1} first`,
          hasPlayableStage: Boolean(liveStage),
        };
      }

      if (!liveStage) {
        return {
          id: item.id,
          level,
          numberLabel: item.numberLabel,
          shortTitle: item.shortTitle,
          description: item.description,
          icon: item.icon,
          state: "locked",
          isCurrent: false,
          isFirstTouch: false,
          completedUnits: 0,
          totalUnits: item.defaultTotalUnits,
          passPct: null,
          lockReason: devUnlockAll
            ? "Mock content not added yet"
            : item.prerequisiteLabel || "Unlock previous stage first",
          hasPlayableStage: false,
        };
      }

      const visibleUnits = liveStage.units.filter(
        (u) => !(liveStage.level === "A1" && u.kind === "word_family"),
      );
      const completedUnits = visibleUnits.filter((u) => u.completed).length;
      const totalUnits = visibleUnits.length;
      const testSummary = evaluateStageTestPass(state.unitScores, liveStage);

      let tileState: StageTileState = "available";
      if (testSummary.completedAll && testSummary.passed) {
        tileState = "completed";
      } else if (state.activeStageId === liveStage.id || completedUnits > 0) {
        tileState = "in_progress";
      }

      return {
        id: liveStage.id,
        level,
        numberLabel: item.numberLabel,
        shortTitle: item.shortTitle,
        description: item.description,
        icon: item.icon,
        state: tileState,
        isCurrent: state.activeStageId === liveStage.id && tileState !== "completed",
        isFirstTouch: completedUnits === 0 && tileState === "in_progress",
        completedUnits,
        totalUnits,
        passPct: testSummary.completedAll ? testSummary.overallPct : null,
        lockReason: null,
        hasPlayableStage: true,
      };
    });

    return {
      level,
      label: meta.label,
      subtitle: meta.subtitle,
      unlocked,
      lockReason: unlocked ? null : meta.unlockAfter,
      tiles,
    };
  });
}
