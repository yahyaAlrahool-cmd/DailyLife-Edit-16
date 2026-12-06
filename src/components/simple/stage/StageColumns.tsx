import type { ReactNode } from "react";

interface StageColumnsProps {
  main: ReactNode;
  side: ReactNode;
  layout?: "aside" | "equal" | "bilingual" | "cover-left";
  className?: string;
}

export function StageColumns({ main, side, layout = "aside", className = "" }: StageColumnsProps) {
  if (layout === "cover-left") {
    return (
      <div
        className={`grid h-full min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] items-start gap-4 overflow-visible lg:grid-cols-[clamp(220px,22vw,300px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-center lg:gap-8 ${className}`}
      >
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">{side}</div>
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-visible">{main}</div>
      </div>
    );
  }

  const gridCols =
    layout === "equal" || layout === "bilingual"
      ? "lg:grid-cols-2 lg:items-start"
      : "lg:grid-cols-[minmax(0,1fr)_clamp(280px,24vw,380px)] lg:items-start";

  return (
    <div
      className={`grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] items-start gap-4 overflow-hidden lg:grid-rows-[minmax(0,1fr)] lg:gap-6 ${gridCols} ${className}`}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">{main}</div>
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">{side}</div>
    </div>
  );
}
