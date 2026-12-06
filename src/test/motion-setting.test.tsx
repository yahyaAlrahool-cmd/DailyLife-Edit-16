import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import { resolveIsReducedMotion, useEffectiveReducedMotion } from "@/lib/simple/motion";
import { simpleSettingsSchema, simpleStoreSnapshotSchema } from "@/lib/simple/schemas";
import {
  SIMPLE_STORE_KEY,
  createDefaultSnapshot,
  localSimpleStore,
  readSnapshotSync,
} from "@/lib/simple/store/local";
import { SimpleShell } from "@/components/simple/SimpleShell";
import { SettingsPage } from "@/components/simple/SettingsPage";
import { PageNavigator } from "@/components/simple/PageNavigator";
import { WordDetailDrawer } from "@/components/simple/WordDetailDrawer";
import { StageRoot } from "@/components/simple/stage/StageRoot";
import { StageStep4PracticeWords } from "@/components/simple/stage/StageStep4PracticeWords";
import { DraggableWordBuilder } from "@/components/simple/stage/DraggableWordBuilder";
import { SessionWorkspaceProvider } from "@/components/simple/SessionWorkspaceContext";

class MockSpeechRec {
  static latest: MockSpeechRec | null = null;
  lang = "en-US";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    MockSpeechRec.latest = this;
  }

  start() {
    this.onstart?.();
  }

  stop() {
    this.onend?.();
  }

  abort() {}
}

type MatchMediaController = {
  setMatches: (next: boolean) => void;
  getListenerCount: () => number;
};

function installMockMatchMedia(initialMatches: boolean): MatchMediaController {
  let matches = initialMatches;
  const listeners = new Set<() => void>();

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      get matches() {
        return query.includes("prefers-reduced-motion") ? matches : false;
      },
      media: query,
      onchange: null,
      addEventListener: (_ev: string, cb: () => void) => {
        listeners.add(cb);
      },
      removeEventListener: (_ev: string, cb: () => void) => {
        listeners.delete(cb);
      },
      addListener: (cb: () => void) => {
        listeners.add(cb);
      },
      removeListener: (cb: () => void) => {
        listeners.delete(cb);
      },
      dispatchEvent: () => false,
    })),
  });

  return {
    setMatches(next: boolean) {
      matches = next;
      for (const cb of [...listeners]) cb();
    },
    getListenerCount() {
      return listeners.size;
    },
  };
}

async function renderWithRouter(node: ReactNode, initialEntry = "/settings") {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const routes = [
    "/learn",
    "/words",
    "/grammar",
    "/library",
    "/progress",
    "/mistakes",
    "/plan",
    "/settings",
  ].map((p) =>
    createRoute({ getParentRoute: () => rootRoute, path: p, component: () => <>{node}</> }),
  );
  const routeTree = rootRoute.addChildren(routes);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

function MotionHookProbe() {
  const reduced = useEffectiveReducedMotion();
  return <span data-testid="motion-hook-state">{reduced ? "reduced" : "animated"}</span>;
}

describe("Motion setting (Always animate / Follow my device / Reduce)", () => {
  const story = MOCK_STORY_PARTS[0]!;

  beforeEach(async () => {
    MockSpeechRec.latest = null;
    await localSimpleStore.resetAll();
  });

  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await localSimpleStore.resetAll();
    installMockMatchMedia(false);
  });

  it("defaults motion to 'always' cleanly and stays backward-compatible with old saved settings missing motion", () => {
    const fresh = createDefaultSnapshot();
    expect(fresh.settings.motion).toBe("always");

    // Old saved settings payload without `motion` field parses cleanly to "always"
    const legacyParsed = simpleSettingsSchema.parse({
      dailyGoalMinutes: 90,
      dayStartHour: 4,
      uiLang: "en",
      showArabic: true,
      showDraftArabic: true,
      showVerifiedArabic: true,
      autoAdvance: true,
      fullscreenSessions: true,
      reduceMotion: false,
      audioSpeed: 1,
    });
    expect(legacyParsed.motion).toBe("always");

    const legacySnapshot = simpleStoreSnapshotSchema.safeParse({
      version: 2,
      settings: { dailyGoalMinutes: 60 },
      progress: {},
      grammar: {},
    });
    expect(legacySnapshot.success).toBe(true);
    if (legacySnapshot.success) {
      expect(legacySnapshot.data.settings.motion).toBe("always");
    }
  });

  it("neutralizes all OS kill-switch CSS rules so 'Always animate' keeps full animations even when OS prefers reduced motion", () => {
    const stylesCss = fs.readFileSync(path.join(process.cwd(), "src/styles.css"), "utf8");
    // Global kill rule (* { animation: none !important; transition: none !important; }) must be gone
    expect(stylesCss).not.toMatch(/animation\s*:\s*none\s*!important/);
    expect(stylesCss).not.toMatch(/transition\s*:\s*none\s*!important/);

    const motionCss = fs.readFileSync(
      path.join(process.cwd(), "src/styles/simple-motion.css"),
      "utf8",
    );
    // Old data-reduce-motion must be removed
    expect(motionCss).not.toContain("data-reduce-motion");
    // Unscoped `@media (prefers-reduced-motion: reduce) { .dh-simple *` must be gone; scoped to [data-motion="device"] only
    expect(motionCss).not.toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.dh-simple\s+\*/,
    );
    expect(motionCss).toContain('.dh-simple[data-motion="device"] *');
    expect(motionCss).toContain('.dh-simple[data-motion="reduce"] *');

    // TapTranslate must not use Tailwind motion-reduce:* classes
    const tapTranslateSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/simple/stage/TapTranslate.tsx"),
      "utf8",
    );
    expect(tapTranslateSrc).not.toContain("motion-reduce:");
  });

  it("renders data-motion='always' on first render and runs full 220ms Step 4 switch/exit timing even with OS prefers-reduced-motion: reduce", async () => {
    installMockMatchMedia(true);
    vi.stubGlobal("SpeechRecognition", MockSpeechRec);
    vi.useFakeTimers();

    expect(resolveIsReducedMotion({ motion: "always" })).toBe(false);

    const { container } = await renderWithRouter(
      <SimpleShell>
        <StageRoot>
          <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
            <StageStep4PracticeWords
              story={story}
              pickedWords={["small"]}
              words350={MOCK_WORDS_350}
              oxford={MOCK_OXFORD_WORDS}
              existingMyWords={[]}
              showArabic={false}
              onSaveWord={async () => {}}
              onMarkPracticed={() => {}}
              onCompleteStep={() => {}}
            />
          </SessionWorkspaceProvider>
        </StageRoot>
      </SimpleShell>,
      "/learn",
    );

    const hosts = container.querySelectorAll(".dh-simple[data-motion]");
    expect(hosts.length).toBeGreaterThanOrEqual(2);
    for (const host of hosts) {
      expect(host).toHaveAttribute("data-motion", "always");
    }

    // Enter mic mode -> full outline draw & ripple classes remain active
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Say it" }));
      await Promise.resolve();
    });
    expect(screen.getByTestId("step4-sayit-ripple")).toBeInTheDocument();

    // Select word -> switch to sentence -> under 'always' with OS reduce ON, it takes full 220ms (NOT 150ms)
    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-big-word"));
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "drawing",
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("step4-example-0"));
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "retracting",
    );

    await act(async () => {
      vi.advanceTimersByTime(160);
    });
    // At 160ms under "always", still retracting because full switch duration is 220ms
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "retracting",
    );

    await act(async () => {
      vi.advanceTimersByTime(65);
    });
    expect(screen.getByTestId("step4-example-0")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "drawing",
    );

    // Exit takes full 220ms too
    await act(async () => {
      fireEvent.click(document.body);
    });
    await act(async () => {
      vi.advanceTimersByTime(160);
    });
    expect(screen.getByTestId("step4-speaking-outline")).toHaveAttribute(
      "data-outline-state",
      "exiting",
    );
    await act(async () => {
      vi.advanceTimersByTime(65);
    });
    expect(screen.queryByTestId("step4-speaking-outline")).not.toBeInTheDocument();
  });

  it("switches SettingsPage Motion options ('Always animate', 'Follow my device', 'Reduce'), sets data-motion immediately, and persists across reload", async () => {
    const mm = installMockMatchMedia(true);

    await renderWithRouter(
      <SimpleShell>
        <SettingsPage />
        <MotionHookProbe />
      </SimpleShell>,
      "/settings",
    );

    const shellRoot = document.querySelector(".dh-simple")!;
    expect(shellRoot).toHaveAttribute("data-motion", "always");
    expect(screen.getByTestId("motion-hook-state")).toHaveTextContent("animated");

    const alwaysBtn = screen.getByRole("radio", { name: /Always animate/i });
    const deviceBtn = screen.getByRole("radio", { name: /Follow my device/i });
    const reduceBtn = screen.getByRole("radio", { name: /^Reduce\b/i });

    expect(alwaysBtn).toHaveAttribute("aria-checked", "true");
    expect(deviceBtn).toHaveAttribute("aria-checked", "false");
    expect(reduceBtn).toHaveAttribute("aria-checked", "false");
    expect(
      screen.getByText(/Play all animations and transitions, even if your device reduces motion/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Match your device and browser reduced-motion preference/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Use only a quick 150 ms opacity fade with no sliding or drawing/i),
    ).toBeInTheDocument();

    // No matchMedia listener is attached in "always" mode
    expect(mm.getListenerCount()).toBe(0);

    // Select "Follow my device" -> follows OS reduced=true and attaches 1 matchMedia listener
    await act(async () => {
      fireEvent.click(deviceBtn);
    });
    expect(shellRoot).toHaveAttribute("data-motion", "device");
    expect(screen.getByTestId("motion-hook-state")).toHaveTextContent("reduced");
    expect(mm.getListenerCount()).toBe(1);

    // OS changes to reduced=false -> reacts immediately
    await act(async () => {
      mm.setMatches(false);
    });
    expect(screen.getByTestId("motion-hook-state")).toHaveTextContent("animated");

    // Select "Reduce" -> always reduced even with OS reduced=false, and detaches matchMedia listener cleanly
    await act(async () => {
      fireEvent.click(reduceBtn);
    });
    expect(shellRoot).toHaveAttribute("data-motion", "reduce");
    expect(screen.getByTestId("motion-hook-state")).toHaveTextContent("reduced");
    expect(mm.getListenerCount()).toBe(0);

    // Verify immediate localStorage persistence and reload re-hydration
    const rawSaved = window.localStorage.getItem(SIMPLE_STORE_KEY);
    expect(rawSaved).toBeTruthy();
    const reparsed = simpleStoreSnapshotSchema.parse(JSON.parse(rawSaved!));
    expect(reparsed.settings.motion).toBe("reduce");
    expect(readSnapshotSync().settings.motion).toBe("reduce");

    cleanup();
    // Simulate reload: fresh render reads saved localStorage state synchronously before paint
    await renderWithRouter(
      <SimpleShell>
        <SettingsPage />
      </SimpleShell>,
      "/settings",
    );
    expect(document.querySelector(".dh-simple")).toHaveAttribute("data-motion", "reduce");
    expect(screen.getByRole("radio", { name: /^Reduce\b/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("uses 150ms opacity cross-fade in PageNavigator and WordDetailDrawer when reduced, and cleans up all listeners/timers on unmount", async () => {
    const mm = installMockMatchMedia(true);
    vi.useFakeTimers();

    // Set "device" mode while OS prefers-reduced-motion=true
    await localSimpleStore.saveSettings({
      ...readSnapshotSync().settings,
      motion: "device",
      reduceMotion: false,
    });

    const navView = render(
      <PageNavigator
        totalPages={3}
        initialIndex={0}
        renderPage={(idx) => <div data-testid={`page-${idx}`}>Page {idx + 1}</div>}
      />,
    );

    expect(mm.getListenerCount()).toBeGreaterThanOrEqual(1);
    const nextBtn = screen.getByRole("button", { name: /Next/i });
    await act(async () => {
      fireEvent.click(nextBtn);
    });

    // Both outgoing & incoming render during 150ms opacity cross-fade with zero horizontal offset
    const inLayer = screen.getByTestId("page-1").parentElement!;
    expect(inLayer.style.transform).toBe("translate3d(0, 0, 0)");

    await act(async () => {
      vi.advanceTimersByTime(170);
    });
    expect(screen.queryByTestId("page-0")).not.toBeInTheDocument();
    expect(screen.getByTestId("page-1")).toBeInTheDocument();

    navView.unmount();
    expect(mm.getListenerCount()).toBe(0);

    // WordDetailDrawer uses opacity classes instead of slide classes in reduced mode
    const drawerView = await renderWithRouter(
      <WordDetailDrawer
        subject={{
          word: "small",
          examples: ["A small bag."],
          source: { stageId: "s1", part: 1, stepName: "Words" },
        }}
        onClose={() => {}}
        words350={MOCK_WORDS_350}
        oxford={MOCK_OXFORD_WORDS}
      />,
      "/words",
    );

    const dialog = screen.getByRole("dialog", { name: /Word detail: small/i });
    expect(dialog).toHaveAttribute("data-motion", "device");
    const panel = screen.getByTestId("word-detail-drawer-panel");
    expect(panel.className).not.toContain("translate-x-full");
    expect(panel.className).toContain("dh-drawer-panel");

    drawerView.unmount();
    expect(mm.getListenerCount()).toBe(0);

    // DraggableWordBuilder mounts & unmounts cleanly in "device" mode without leaking matchMedia listeners
    const dndView = render(
      <DraggableWordBuilder
        tokens={["I", "like", "dogs"]}
        expectedTokens={["I", "like", "dogs"]}
        mode="words"
        checked={false}
        onCheckResult={() => {}}
      />,
    );
    expect(mm.getListenerCount()).toBe(1);
    dndView.unmount();
    expect(mm.getListenerCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
