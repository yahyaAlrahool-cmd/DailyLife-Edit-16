import { useEffect, useState } from "react";

interface KeyboardLayoutMapLike {
  get(key: string): string | undefined;
}

interface KeyboardNavigatorLike {
  getLayoutMap?: () => Promise<KeyboardLayoutMapLike>;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

const SAMPLE_LATIN_KEY_CODES = [
  "KeyQ",
  "KeyW",
  "KeyE",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyZ",
  "KeyX",
  "KeyC",
] as const;

const PROXY_SENTINEL = "\u200B";
const ASCII_LATIN_LETTER_RE = /^[a-zA-Z]$/;
const UNICODE_LETTER_RE = /^\p{L}$/u;

export type KeyboardLanguageColor = "#2fd37a" | "#ff9f43";

export interface UseKeyboardLanguageOptions {
  enabled?: boolean;
}

export interface UseKeyboardLanguageResult {
  isEnglishLatin: boolean;
  color: KeyboardLanguageColor;
}

/**
 * Classifies a typed text snippet (single key or IME/beforeinput chunk).
 * Returns `true` if the latest letter is ASCII Latin [a-zA-Z],
 * `false` if the latest letter is any other Unicode letter (e.g. Arabic),
 * or `null` if the snippet contains no letters (spaces, digits, punctuation).
 */
export function classifyTypedKeyboardText(rawText: string): boolean | null {
  const cleaned = rawText.replaceAll(PROXY_SENTINEL, "");
  let verdict: boolean | null = null;
  for (const ch of Array.from(cleaned)) {
    if (ASCII_LATIN_LETTER_RE.test(ch)) {
      verdict = true;
    } else if (UNICODE_LETTER_RE.test(ch)) {
      verdict = false;
    }
  }
  return verdict;
}

/**
 * Evaluates a KeyboardLayoutMap sample against KeyQ/W/E/A/S/D/Z/X/C.
 * Returns `true` if >= 80% of sampled keys map to basic Latin letters a-z,
 * `false` otherwise, or `null` if no sample keys were present.
 */
export function evaluateKeyboardLayoutMap(layoutMap: KeyboardLayoutMapLike): boolean | null {
  let latinCount = 0;
  let totalSampled = 0;

  for (const code of SAMPLE_LATIN_KEY_CODES) {
    const mapped = layoutMap.get(code);
    if (typeof mapped === "string" && mapped.length > 0) {
      totalSampled += 1;
      if (/^[a-z]$/i.test(mapped)) {
        latinCount += 1;
      }
    }
  }

  if (totalSampled === 0) return null;
  return latinCount / totalSampled >= 0.8;
}

export function useKeyboardLanguage(
  options: UseKeyboardLanguageOptions = {},
): UseKeyboardLanguageResult {
  const { enabled = true } = options;
  const [isEnglishLatin, setIsEnglishLatin] = useState(true);

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    let cancelled = false;
    const nav =
      typeof navigator !== "undefined"
        ? (navigator as Navigator & { keyboard?: KeyboardNavigatorLike })
        : undefined;
    const kb = nav?.keyboard;

    const readLayoutMap = () => {
      if (!kb || typeof kb.getLayoutMap !== "function") return;
      try {
        void kb
          .getLayoutMap()
          .then((map) => {
            if (cancelled || !map || typeof map.get !== "function") return;
            const detected = evaluateKeyboardLayoutMap(map);
            if (detected !== null) {
              setIsEnglishLatin(detected);
            }
          })
          .catch(() => {
            // Restricted iframe or permissions policy: fall back cleanly to key input detection
          });
      } catch {
        // Ignore synchronous error in unsupported runtimes
      }
    };

    readLayoutMap();

    const onWindowFocus = () => {
      readLayoutMap();
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        readLayoutMap();
      }
    };

    const onLayoutChange = () => {
      readLayoutMap();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (Array.from(event.key).length !== 1) return;
      const verdict = classifyTypedKeyboardText(event.key);
      if (verdict !== null) {
        setIsEnglishLatin(verdict);
      }
    };

    const onBeforeInput = (event: Event) => {
      const data = (event as InputEvent).data;
      if (!data) return;
      const verdict = classifyTypedKeyboardText(data);
      if (verdict !== null) {
        setIsEnglishLatin(verdict);
      }
    };

    const onComposition = (event: Event) => {
      const data = (event as CompositionEvent).data;
      if (!data) return;
      const verdict = classifyTypedKeyboardText(data);
      if (verdict !== null) {
        setIsEnglishLatin(verdict);
      }
    };

    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("beforeinput", onBeforeInput, true);
    window.addEventListener("compositionupdate", onComposition, true);
    window.addEventListener("compositionend", onComposition, true);
    kb?.addEventListener?.("layoutchange", onLayoutChange);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("beforeinput", onBeforeInput, true);
      window.removeEventListener("compositionupdate", onComposition, true);
      window.removeEventListener("compositionend", onComposition, true);
      kb?.removeEventListener?.("layoutchange", onLayoutChange);
    };
  }, [enabled]);

  return {
    isEnglishLatin,
    color: isEnglishLatin ? "#2fd37a" : "#ff9f43",
  };
}
