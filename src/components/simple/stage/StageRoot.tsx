import { forwardRef, useEffect, type ReactNode } from "react";
import type { MotionSetting } from "@/lib/simple/schemas";
import { useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";

interface StageRootProps {
  children: ReactNode;
  motion?: MotionSetting;
  stepKey?: string;
  className?: string;
}

export const StageRoot = forwardRef<HTMLDivElement, StageRootProps>(function StageRoot(
  { children, motion, stepKey, className = "" },
  ref,
) {
  const storeMotion = useSimpleStoreSelector((s) => s.settings.motion);
  const resolvedMotion: MotionSetting = motion ?? storeMotion ?? "always";

  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncVisibility = () => {
      document.documentElement.toggleAttribute("data-tab-hidden", document.hidden);
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      document.documentElement.removeAttribute("data-tab-hidden");
    };
  }, []);

  return (
    <div
      ref={ref}
      data-motion={resolvedMotion}
      data-step-key={stepKey}
      style={{ colorScheme: "dark" }}
      className={`dh-simple dh-stage-root fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-[#0f0d0e] text-[#f4f1f0] ${className}`}
    >
      {children}
    </div>
  );
});
