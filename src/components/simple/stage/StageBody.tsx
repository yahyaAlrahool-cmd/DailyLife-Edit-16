import type { ReactNode } from "react";

interface StageBodyProps {
  children: ReactNode;
  centerShort?: boolean;
  className?: string;
}

export function StageBody({ children, centerShort = false, className = "" }: StageBodyProps) {
  return (
    <main className="dh-stage-body-main min-h-0 overflow-visible">
      <div
        className={`dh-stage-container flex h-full min-h-0 flex-col overflow-visible py-3 lg:py-4 ${
          centerShort ? "justify-center pb-[6vh]" : ""
        } ${className}`}
      >
        {children}
      </div>
    </main>
  );
}
