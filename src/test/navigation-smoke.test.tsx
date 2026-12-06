import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRouter,
  rootRouteId,
} from "@tanstack/react-router";
import { routeTree } from "@/routeTree.gen";
import { localSimpleStore } from "@/lib/simple/store/local";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function createTestRouter(initialPath = "/learn") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

function filterUnexpectedErrors(calls: unknown[][]): unknown[][] {
  return calls.filter((args) => {
    const first = String(args[0] ?? "");
    // React 19 in jsdom warns when RootShell renders <html> inside RTL's container <div>.
    if (first.includes("cannot be a child of") || first.includes("validateDOMNesting")) {
      return false;
    }
    return true;
  });
}

const ALL_APP_ROUTES = [
  "/",
  "/learn",
  "/learn/level",
  "/learn/session/my-first-day-p1",
  "/learn/report/test-1",
  "/words",
  "/words/my/hello",
  "/mistakes",
  "/grammar",
  "/grammar/path",
  "/grammar/rule/1",
  "/grammar/stage/1",
  "/library",
  "/library/my-first-day",
  "/progress",
  "/progress/today",
  "/progress/day/2026-12-03",
  "/plan",
  "/settings",
  "/auth",
  "/forgot-password",
  "/reset-password",
  "/dev/review",
  "/path",
  "/path/stage/A1-1",
  "/path/unit/a1-1-listen",
  "/placement",
  "/tutor",
  "/dictionary",
  "/notes",
  "/phrases",
  "/review",
  "/session",
  "/today",
] as const;

beforeEach(async () => {
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  window.localStorage.clear();
  await localSimpleStore.resetAll();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Navigation smoke suite", () => {
  it("matches every wired route to a concrete route entry", () => {
    const router = createTestRouter("/");
    for (const path of ALL_APP_ROUTES) {
      const matches = router.matchRoutes(path);
      expect(matches.at(-1)?.routeId, `Expected match for ${path}`).not.toBe(rootRouteId);
    }
  });

  it("renders SimpleShell solely on / and /learn with zero AppShell or orange theme toggle", async () => {
    const router = createTestRouter("/");
    await router.load();

    const { container } = render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe("/learn"));
    expect(await screen.findByRole("button", { name: /Continue/i })).toBeInTheDocument();

    // Sole SimpleShell nav exists and no legacy Classic AppShell / theme toggle remains
    expect(screen.getAllByRole("link", { name: /^Words$/i }).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: /Switch theme|Advanced path/i }),
    ).not.toBeInTheDocument();
    expect(container.innerHTML).not.toContain("#EA580C");
  });

  it("navigates across all primary SimpleShell links cleanly without console errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const router = createTestRouter("/learn");
    await router.load();

    render(<RouterProvider router={router} />);

    // Landing on /learn
    await waitFor(() => expect(router.state.location.pathname).toBe("/learn"));
    expect(await screen.findByRole("button", { name: /Continue/i })).toBeInTheDocument();

    const navTargets: Array<{ linkName: RegExp; expectedPath: string; marker: RegExp }> = [
      { linkName: /^Words$/i, expectedPath: "/words", marker: /350/i },
      { linkName: /^Grammar$/i, expectedPath: "/grammar", marker: /Grammar/i },
      { linkName: /^Library$/i, expectedPath: "/library", marker: /Library/i },
      { linkName: /^Progress$/i, expectedPath: "/progress", marker: /Progress/i },
      { linkName: /^Plan$/i, expectedPath: "/plan", marker: /Plan|Week/i },
      { linkName: /^Settings$/i, expectedPath: "/settings", marker: /Settings/i },
      { linkName: /^Learn$/i, expectedPath: "/learn", marker: /Continue/i },
    ];

    for (const target of navTargets) {
      const links = screen.getAllByRole("link", { name: target.linkName });
      fireEvent.click(links[0]!);
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(target.expectedPath);
      });
      await waitFor(() => {
        expect(screen.getAllByText(target.marker).length).toBeGreaterThan(0);
      });
    }

    expect(filterUnexpectedErrors(errorSpy.mock.calls)).toEqual([]);
  });

  it("redirects all 12 legacy classic-UI paths cleanly into Simple Mode equivalents", async () => {
    const redirects: ReadonlyArray<readonly [string, string]> = [
      ["/path", "/learn"],
      ["/path/", "/learn"],
      ["/path/stage/A1-1", "/learn"],
      ["/path/unit/a1-1-listen", "/learn"],
      ["/session", "/learn"],
      ["/today", "/learn"],
      ["/tutor", "/learn"],
      ["/review", "/words"],
      ["/dictionary", "/words"],
      ["/phrases", "/words"],
      ["/notes", "/mistakes"],
      ["/placement", "/learn/level"],
    ];

    for (const [legacyPath, expectedDest] of redirects) {
      const router = createTestRouter(legacyPath);
      await router.load();
      expect(router.state.location.pathname, `Redirect for ${legacyPath}`).toBe(expectedDest);
    }
  });

  it("runs the optional Find my level placement check on /learn/level and saves result to SimpleStore", async () => {
    const router = createTestRouter("/learn/level");
    await router.load();

    render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe("/learn/level"));

    const startBtn = await screen.findByRole(
      "button",
      { name: /Find my level/i },
      { timeout: 5000 },
    );
    fireEvent.click(startBtn);

    let guard = 0;
    while (screen.queryByRole("button", { name: /Next question/i }) && guard < 20) {
      guard += 1;
      const optionBtns = Array.from(document.querySelectorAll("button[aria-pressed]"));
      expect(optionBtns.length).toBeGreaterThan(0);
      fireEvent.click(optionBtns[0]!);
      fireEvent.click(screen.getByRole("button", { name: /Next question/i }));
    }

    fireEvent.click(await screen.findByRole("button", { name: /Skip writing/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Finish & apply level/i }));

    expect(await screen.findByText(/Skill Profile Ready/i)).toBeInTheDocument();

    const persisted = await localSimpleStore.getProgress();
    expect(persisted.placementResult).toBeTruthy();
    expect(persisted.placementResult?.placedLevel).toMatch(/^(A1|A2|B1|B2)$/);
  });

  it("renders dynamic Simple routes and 404 fallback cleanly", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const path of [
      "/learn/level",
      "/learn/session/my-first-day-p1",
      "/grammar/path",
      "/grammar/rule/1",
      "/library/my-first-day",
      "/progress/today",
      "/progress/day/2026-12-03",
      "/mistakes",
    ]) {
      const router = createTestRouter(path);
      await router.load();
      const { unmount } = render(<RouterProvider router={router} />);
      await waitFor(() => expect(router.state.location.pathname).toBe(path));
      unmount();
    }

    cleanup();
    const notFoundRouter = createTestRouter("/does-not-exist-xyz");
    await notFoundRouter.load();
    render(<RouterProvider router={notFoundRouter} />);
    expect(await screen.findByText(/Page not found/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go home|Back to Learn/i })).toBeInTheDocument();

    expect(filterUnexpectedErrors(errorSpy.mock.calls)).toEqual([]);
  });
});
