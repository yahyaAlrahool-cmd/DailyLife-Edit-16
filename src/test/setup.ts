import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { resetSafeAudioStateForTests } from "@/lib/simple/audio/safe-start";

afterEach(() => {
  resetSafeAudioStateForTests();
});

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

if (typeof Storage !== "undefined") {
  const nativeSetTimeout = globalThis.setTimeout;
  const runWithoutFakeStorageTimer = <T>(fn: () => T): T => {
    if (globalThis.setTimeout === nativeSetTimeout) {
      return fn();
    }
    const fakeSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (() => 0) as unknown as typeof setTimeout;
    try {
      return fn();
    } finally {
      globalThis.setTimeout = fakeSetTimeout;
    }
  };

  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string): void {
    runWithoutFakeStorageTimer(() => origSetItem.call(this, key, value));
  };

  const origRemoveItem = Storage.prototype.removeItem;
  Storage.prototype.removeItem = function (key: string): void {
    runWithoutFakeStorageTimer(() => origRemoveItem.call(this, key));
  };

  const origClear = Storage.prototype.clear;
  Storage.prototype.clear = function (): void {
    runWithoutFakeStorageTimer(() => origClear.call(this));
  };
}
