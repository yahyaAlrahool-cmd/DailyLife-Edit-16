export type FullscreenMode = "native" | "ios_overlay";

export function detectFullscreenMode(): FullscreenMode {
  if (typeof document === "undefined") return "ios_overlay";
  const el = document.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
  };
  if (document.fullscreenEnabled && typeof el.requestFullscreen === "function") {
    return "native";
  }
  return "ios_overlay";
}

export async function enterFullscreenSafely(target?: HTMLElement | null): Promise<FullscreenMode> {
  if (typeof document === "undefined") return "ios_overlay";
  const el = (target ?? document.documentElement) as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
  };
  if (document.fullscreenEnabled && typeof el.requestFullscreen === "function") {
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      }
      return "native";
    } catch {
      return "ios_overlay";
    }
  }
  return "ios_overlay";
}

export async function exitFullscreenSafely(): Promise<void> {
  if (typeof document === "undefined") return;
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      await document.exitFullscreen();
    }
  } catch {
    // Ignore rejection
  }
}

export interface WakeLockController {
  release: () => Promise<void>;
}

export async function requestScreenWakeLock(): Promise<WakeLockController | null> {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return null;
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    const sentinel = await nav.wakeLock?.request("screen");
    if (!sentinel) return null;
    return {
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // ignore
        }
      },
    };
  } catch {
    return null;
  }
}
