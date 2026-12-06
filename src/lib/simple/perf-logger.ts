export interface FreezeLogEntry {
  id: number;
  atIso: string;
  perfMs: number;
  kind: string;
  detail: string;
  durationMs?: number;
}

const ARMED_KEY = "dh-freeze-log-armed";
const MAX_ENTRIES = 160;

let nextId = 1;
let entries: FreezeLogEntry[] = [];
const listeners = new Set<() => void>();
let activeObserver: PerformanceObserver | null = null;
let activeHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let observerRefCount = 0;

function notify(): void {
  listeners.forEach((cb) => cb());
}

export function isFreezeLoggerArmed(): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(ARMED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFreezeLoggerArmed(armed: boolean): void {
  if (!import.meta.env.DEV || typeof window === "undefined") return;
  try {
    if (armed) {
      window.sessionStorage.setItem(ARMED_KEY, "1");
    } else {
      window.sessionStorage.removeItem(ARMED_KEY);
    }
  } catch {
    // ignore storage failures
  }
  notify();
}

export function getFreezeLogs(): readonly FreezeLogEntry[] {
  return entries;
}

export function clearFreezeLogs(): void {
  entries = [];
  notify();
}

export function subscribeFreezeLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function logPerfEvent(kind: string, detail = "", durationMs?: number): void {
  if (!import.meta.env.DEV || typeof window === "undefined") return;
  const armed = isFreezeLoggerArmed();
  const isHeavy = durationMs !== undefined && durationMs >= 50;
  if (!armed && !isHeavy) return;

  const perfMs =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? Math.round(performance.now())
      : Date.now();

  if (armed && typeof performance !== "undefined" && typeof performance.mark === "function") {
    try {
      performance.mark(`dh:${kind}`);
    } catch {
      // ignore
    }
  }

  const entry: FreezeLogEntry = {
    id: nextId++,
    atIso: new Date().toISOString().slice(11, 23),
    perfMs,
    kind,
    detail,
    ...(durationMs !== undefined ? { durationMs: Math.round(durationMs) } : {}),
  };

  entries = [...entries.slice(-(MAX_ENTRIES - 1)), entry];
  notify();
}

export function attachFreezeObserver(): () => void {
  if (!import.meta.env.DEV || typeof window === "undefined") {
    return () => {};
  }

  observerRefCount += 1;

  if (observerRefCount === 1) {
    if (typeof PerformanceObserver !== "undefined") {
      try {
        const obs = new PerformanceObserver((list) => {
          for (const item of list.getEntries()) {
            if (item.duration >= 50) {
              logPerfEvent("longtask", item.name || "main-thread", item.duration);
            }
          }
        });
        obs.observe({ entryTypes: ["longtask"] });
        activeObserver = obs;
      } catch {
        activeObserver = null;
      }
    }

    let lastBeat =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();
    activeHeartbeatTimer = setInterval(() => {
      const now =
        typeof performance !== "undefined" && typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      const gap = now - lastBeat;
      lastBeat = now;
      if (gap >= 450 && document.visibilityState === "visible") {
        logPerfEvent("main-thread-stall", `interval gap ${Math.round(gap)}ms`, gap);
      }
    }, 250);
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    observerRefCount = Math.max(0, observerRefCount - 1);
    if (observerRefCount === 0) {
      if (activeObserver) {
        try {
          activeObserver.disconnect();
        } catch {
          // ignore
        }
        activeObserver = null;
      }
      if (activeHeartbeatTimer !== null) {
        clearInterval(activeHeartbeatTimer);
        activeHeartbeatTimer = null;
      }
    }
  };
}
