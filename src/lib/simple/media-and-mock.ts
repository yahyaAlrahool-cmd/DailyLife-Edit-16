let anyMockUsed = false;
const mockListeners = new Set<() => void>();

export function markMockUsed(isMock: boolean): void {
  if (isMock && !anyMockUsed) {
    anyMockUsed = true;
    mockListeners.forEach((cb) => cb());
  }
}

export function isUsingMockData(): boolean {
  return anyMockUsed;
}

export function subscribeMockDataFlag(listener: () => void): () => void {
  mockListeners.add(listener);
  return () => {
    mockListeners.delete(listener);
  };
}

export function resetMockDataFlag(): void {
  anyMockUsed = false;
}

export function resolveMediaUrl(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  if (/^(https?:|data:|blob:|\/assets\/)/.test(rawPath)) return rawPath;
  const base =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env["VITE_MEDIA_BASE_URL"] as string | undefined)
      : undefined;
  if (!base) {
    return rawPath.startsWith("/") ? rawPath : `/media/${rawPath}`;
  }
  const trimmedBase = base.replace(/\/+$/, "");
  const trimmedPath = rawPath.replace(/^\/+/, "");
  return `${trimmedBase}/${trimmedPath}`;
}
