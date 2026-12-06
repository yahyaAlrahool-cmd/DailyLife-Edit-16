import { useEffect, useState, type RefObject } from "react";
import type { MotionSetting } from "@/lib/simple/schemas";
import { useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";

export const DEFAULT_MOTION_SETTING: MotionSetting = "always";
export const REDUCED_MOTION_FADE_MS = 150;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function isValidMotionSetting(value: string | null | undefined): value is MotionSetting {
  return value === "always" || value === "device" || value === "reduce";
}

export function getDevicePrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia(REDUCED_MOTION_QUERY)?.matches);
}

export function subscribeDeviceReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  if (!mql) return () => {};

  const handler = () => onChange();
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", handler);
    return () => {
      mql.removeEventListener("change", handler);
    };
  }
  if (typeof mql.addListener === "function") {
    mql.addListener(handler);
    return () => {
      mql.removeListener(handler);
    };
  }
  return () => {};
}

export function readMotionAttribute(element: Element | null | undefined): MotionSetting | null {
  if (!element || typeof element.closest !== "function") return null;
  const host = element.closest("[data-motion]");
  const attr = host?.getAttribute("data-motion");
  return isValidMotionSetting(attr) ? attr : null;
}

/**
 * Resolves whether motion should be reduced right now.
 * - "always": false (never reads OS matchMedia)
 * - "reduce": true (never reads OS matchMedia)
 * - "device": checks OS prefers-reduced-motion
 */
export function resolveIsReducedMotion(options?: {
  motion?: MotionSetting;
  reduceMotion?: boolean;
  element?: Element | null;
}): boolean {
  const domMotion = readMotionAttribute(options?.element);
  if (domMotion !== null) {
    if (domMotion === "always") return false;
    if (domMotion === "reduce") return true;
    return getDevicePrefersReducedMotion();
  }

  if (options?.motion !== undefined) {
    if (options.motion === "always") return false;
    if (options.motion === "reduce") return true;
    return getDevicePrefersReducedMotion();
  }

  if (options?.reduceMotion !== undefined) {
    return Boolean(options.reduceMotion);
  }

  return false;
}

/**
 * Reactive hook backed by SimpleStore's `settings.motion` (or an explicit override / DOM host).
 * Registers a `matchMedia` listener ONLY when resolved mode is "device", with guaranteed cleanup.
 */
export function useEffectiveReducedMotion(
  motionOverride?: MotionSetting,
  elementRef?: RefObject<Element | null>,
): boolean {
  const storeMotion = useSimpleStoreSelector((s) => s.settings.motion);
  const [deviceTick, setDeviceTick] = useState(0);

  const domMotion = readMotionAttribute(elementRef?.current);
  const effectiveMode: MotionSetting = domMotion ?? motionOverride ?? storeMotion ?? "always";

  useEffect(() => {
    if (effectiveMode !== "device") return;
    setDeviceTick((t) => t + 1);
    return subscribeDeviceReducedMotion(() => {
      setDeviceTick((t) => t + 1);
    });
  }, [effectiveMode]);

  void deviceTick;

  if (effectiveMode === "always") return false;
  if (effectiveMode === "reduce") return true;
  return getDevicePrefersReducedMotion();
}
