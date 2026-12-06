import type { WeeklyPlanData } from "@/lib/simple/schemas";

export const MOCK_WEEKLY_PLAN: WeeklyPlanData = {
  title: "Foundation routine",
  subtitle: "4 weeks · builds your daily English habit",
  days: Array.from({ length: 28 }, (_, idx) => {
    const week = Math.floor(idx / 7) + 1;
    const day = (idx % 7) + 1;
    const ruleIndex = (idx % 17) + 1;
    return {
      week,
      day,
      words: day === 7 ? "Review 20 words" : "10 words",
      grammar: day === 7 ? "Mix quiz" : `Rule ${ruleIndex}`,
      practice: day % 2 === 0 ? "Listening + speaking" : "Reading + typing",
      minutes: 30,
    };
  }),
};
