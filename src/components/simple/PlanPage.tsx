import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";
import { loadWeeklyPlan } from "@/lib/simple/data";
import { formatGoalLabel } from "@/lib/simple/plan";
import type { WeeklyPlanData } from "@/lib/simple/schemas";
import { useSimpleStoreActions, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";

export function PlanPage() {
  const settings = useSimpleStoreSelector((s) => s.settings);
  const progress = useSimpleStoreSelector((s) => s.progress);
  const { updateProgress } = useSimpleStoreActions();
  const [plan, setPlan] = useState<WeeklyPlanData | null>(null);
  const [selectedWeek, setSelectedWeek] = useState(1);

  useEffect(() => {
    let active = true;
    void loadWeeklyPlan().then((data) => {
      if (active) setPlan(data);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!plan) {
    return <div className="dh-simple-card p-6 text-sm text-[#a8a2a3]">Loading study plan...</div>;
  }

  const lang = settings.uiLang;
  const weekDays = plan.days.filter((d) => d.week === selectedWeek);
  const completedSet = new Set(progress.completedPlanDays);
  const totalDone = completedSet.size;
  const activeDayNumber = Math.min(28, totalDone + 1);

  function toggleDay(week: number, day: number) {
    const key = `w${week}-d${day}`;
    const next = new Set(progress.completedPlanDays);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    void updateProgress({ completedPlanDays: Array.from(next) });
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Week pills */}
      <div className="flex flex-wrap gap-2.5" role="tablist" aria-label="Plan weeks">
        {[1, 2, 3, 4].map((w) => (
          <button
            key={w}
            type="button"
            role="tab"
            aria-selected={selectedWeek === w}
            data-active={selectedWeek === w ? "true" : "false"}
            onClick={() => setSelectedWeek(w)}
            className="dh-simple-pill"
          >
            {pickUi(UI_STRINGS.plan.week, lang)} {w}
          </button>
        ))}
      </div>

      {/* Header matching Weekly routine screenshot */}
      <div dir={lang === "ar" ? "rtl" : "ltr"} className="space-y-1">
        <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
          {lang === "ar" ? pickUi(UI_STRINGS.plan.title, "ar") : plan.title}
        </h1>
        <p className="text-sm text-[#a8a2a3]">
          {formatGoalLabel(settings.dailyGoalMinutes)} · {plan.subtitle}
        </p>
      </div>

      {/* 7 Day Rows */}
      <div className="space-y-3">
        {weekDays.map((row) => {
          const globalDay = (row.week - 1) * 7 + row.day;
          const key = `w${row.week}-d${row.day}`;
          const done = completedSet.has(key);
          const isToday = globalDay === activeDayNumber;

          return (
            <div
              key={key}
              className="grid grid-cols-[72px_1fr_44px] items-center gap-3 sm:grid-cols-[88px_repeat(3,minmax(0,1fr))_44px]"
            >
              <span
                dir={lang === "ar" ? "rtl" : "ltr"}
                className={`text-sm font-semibold dh-simple-tabular ${
                  isToday ? "text-[#2fd37a]" : "text-[#a8a2a3]"
                }`}
              >
                {pickUi(UI_STRINGS.plan.day, lang)} {row.day}
              </span>

              <div className="col-span-1 grid grid-cols-1 gap-2 sm:col-span-3 sm:grid-cols-3">
                <div className="dh-simple-card flex min-h-[44px] items-center justify-center px-3 text-center text-xs font-medium text-[#f4f1f0] sm:text-sm">
                  {row.words}
                </div>
                <div className="dh-simple-card flex min-h-[44px] items-center justify-center px-3 text-center text-xs font-medium text-[#f4f1f0] sm:text-sm">
                  {row.grammar}
                </div>
                <div className="dh-simple-card flex min-h-[44px] items-center justify-center px-3 text-center text-xs font-medium text-[#f4f1f0] sm:text-sm">
                  {row.practice}
                </div>
              </div>

              <button
                type="button"
                role="checkbox"
                aria-checked={done}
                aria-label={`Mark Week ${row.week} Day ${row.day} ${done ? "incomplete" : "done"}`}
                onClick={() => toggleDay(row.week, row.day)}
                className={`flex size-11 items-center justify-center rounded-[12px] border transition-colors ${
                  done
                    ? "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
                    : "border-[#2b2728] bg-[#1b1819] text-transparent hover:border-[#5d5658]"
                }`}
              >
                <Check className="size-5 stroke-[2.5]" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom centered status pill */}
      <div className="flex justify-center pt-2">
        <div
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="dh-simple-card inline-flex items-center gap-4 rounded-full px-5 py-2.5 text-sm font-semibold text-[#f4f1f0] dh-simple-tabular"
        >
          <span>
            {pickUi(UI_STRINGS.plan.day, lang)} {activeDayNumber} ·{" "}
            {pickUi(UI_STRINGS.plan.todayLabel, lang)}
          </span>
          <span className="text-[#a8a2a3]">
            {totalDone} / {plan.days.length} {pickUi(UI_STRINGS.plan.doneLabel, lang)}
          </span>
        </div>
      </div>
    </div>
  );
}
