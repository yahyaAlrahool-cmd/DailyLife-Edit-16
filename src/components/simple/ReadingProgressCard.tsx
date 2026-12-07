import {
  summarizeReadingProgress,
  type ReadingHistoryEntry,
  type ReadingProgressTrend,
} from "@/lib/simple/reading-recorder";

const BAR_SHADES = ["#1c663f", "#21804e", "#269a5e", "#2cb86e", "#34d880"] as const;
const MAX_BAR_HEIGHT_PX = 168;
const MIN_BAR_HEIGHT_PX = 44;

function getBarColor(index: number, count: number): string {
  if (count <= 1 || index === count - 1) return "#34d880";
  const mapped = Math.min(
    BAR_SHADES.length - 2,
    Math.floor((index / Math.max(1, count - 1)) * (BAR_SHADES.length - 1)),
  );
  return BAR_SHADES[mapped] ?? "#269a5e";
}

function getDeltaChipClasses(trend: ReadingProgressTrend): string {
  if (trend === "up") {
    return "border-[#1f6b45] bg-[#0f2a1c] text-[#34d880]";
  }
  if (trend === "down") {
    return "border-[#6b2428] bg-[#2a1214] text-[#ff5d5d]";
  }
  return "border-[#2b2728] bg-[#1b1819] text-[#a8a2a3]";
}

function formatDeltaLabel(deltaPct: number): string {
  if (deltaPct > 0) return `+${deltaPct}%`;
  return `${deltaPct}%`;
}

export interface ReadingProgressCardProps {
  attempts: readonly Pick<ReadingHistoryEntry, "id" | "startedAt" | "wpm">[];
}

export function ReadingProgressCard({ attempts }: ReadingProgressCardProps) {
  const summary = summarizeReadingProgress(attempts);
  if (summary.points.length === 0) {
    return null;
  }

  const maxWpm = Math.max(1, ...summary.points.map((p) => p.wpm));

  return (
    <section
      data-testid="reading-progress-card"
      dir="ltr"
      className="rounded-[26px] border border-[#262224] bg-[#151315] p-6 sm:p-8"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-[#a8a2a3]">READING</h2>
        {summary.deltaPct !== null && (
          <span
            data-testid="reading-progress-delta"
            data-trend={summary.trend}
            className={`dh-simple-tabular rounded-full border px-3.5 py-1 text-xs font-bold ${getDeltaChipClasses(summary.trend)}`}
          >
            {formatDeltaLabel(summary.deltaPct)}
          </span>
        )}
      </div>

      <div className="mt-6 flex items-end justify-center gap-3 sm:gap-10">
        {summary.points.map((point, idx) => {
          const barHeightPx = Math.max(
            MIN_BAR_HEIGHT_PX,
            Math.round((point.wpm / maxWpm) * MAX_BAR_HEIGHT_PX),
          );
          const barColor = getBarColor(idx, summary.points.length);
          return (
            <div
              key={point.id}
              data-testid="reading-progress-bar-col"
              className="flex flex-col items-center gap-3"
            >
              <div className="flex items-baseline gap-1 whitespace-nowrap">
                <span className="dh-simple-tabular text-lg font-extrabold leading-none text-[#f4f1f0] sm:text-[22px]">
                  {point.wpm}
                </span>
                <span className="text-[11px] font-medium text-[#a8a2a3]">wpm</span>
              </div>

              <div
                data-testid="reading-progress-bar"
                className="w-12 rounded-[14px] sm:w-[92px]"
                style={{
                  height: `${barHeightPx}px`,
                  backgroundColor: barColor,
                }}
              />

              <span className="whitespace-nowrap text-xs font-medium text-[#a8a2a3]">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
