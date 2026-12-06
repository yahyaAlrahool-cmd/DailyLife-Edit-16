import { useMemo, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { MOCK_OXFORD_WORDS, MOCK_STORY_PARTS, MOCK_WORDS_350 } from "@/content/simple/mock/data";
import {
  ONLINE_DICTIONARY_CACHE_KEY,
  findStoryExampleSentences,
  getCachedOnlineDictionaryEntry,
  lookupLocalDictionary,
  lookupOnlineDictionary,
  searchLocalDictionary,
} from "@/lib/simple/dictionary";
import { localSimpleStore } from "@/lib/simple/store/local";
import { createMyWordRecord, formatWordSourceTag } from "@/lib/simple/word-bank";
import {
  SessionWorkspaceProvider,
  createSessionFooterStore,
  useRegisterSessionFooter,
  useSessionFooterSnapshot,
} from "@/components/simple/SessionWorkspaceContext";
import { WordsHubPage } from "@/components/simple/WordsHubPage";
import { MistakesBankPage } from "@/components/simple/MistakesBankPage";
import { StageStep5ReadAndType } from "@/components/simple/stage/StageStep5ReadAndType";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderWithRouter(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const wordsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words",
    component: () => null,
  });
  const wordDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/words/my/$wordId",
    component: () => null,
  });
  const mistakesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/mistakes",
    component: () => null,
  });
  const levelRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/learn/level",
    component: () => null,
  });
  const learnStageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/learn/session/$stageId",
    component: () => null,
  });
  const grammarRuleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/grammar/rule/$id",
    component: () => null,
  });
  const routeTree = rootRoute.addChildren([
    indexRoute,
    wordsRoute,
    wordDetailRoute,
    mistakesRoute,
    levelRoute,
    learnStageRoute,
    grammarRuleRoute,
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("PART 3C: Word detail pages, dictionary adapter & 3B loop regression", () => {
  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    window.localStorage.clear();
    await localSimpleStore.resetAll();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not infinite-loop when SessionWorkspaceProvider passes an inline { setFooterState } object", () => {
    let parentRenderCount = 0;
    let childRenderCount = 0;

    function FooterChild({ stat }: { stat: string }) {
      childRenderCount += 1;
      useRegisterSessionFooter({ centerStat: stat }, [stat]);
      return <span data-testid="footer-child">{stat}</span>;
    }

    function InlineProviderHost() {
      parentRenderCount += 1;
      const store = useMemo(() => createSessionFooterStore(), []);
      const snapshot = useSessionFooterSnapshot(store);
      return (
        <SessionWorkspaceProvider value={{ setFooterState: store.setFooterState }}>
          <FooterChild stat="1 of 5" />
          <span data-testid="footer-snapshot">{snapshot.centerStat ?? ""}</span>
        </SessionWorkspaceProvider>
      );
    }

    render(<InlineProviderHost />);
    expect(screen.getByTestId("footer-snapshot")).toHaveTextContent("1 of 5");
    expect(parentRenderCount).toBeLessThan(5);
    expect(childRenderCount).toBeLessThan(5);
  });

  it("ports local dictionary data/lookup and caches online Free Dictionary lookups offline", async () => {
    // Ported exact + prefix lookups from dictionary-dev-sample.json
    const planEntries = lookupLocalDictionary("Plan!");
    expect(planEntries).toHaveLength(2);
    expect(planEntries.map((e) => e.partOfSpeech)).toEqual(["noun", "verb"]);

    const prefixMatches = searchLocalDictionary("co");
    expect(prefixMatches.some((e) => e.word === "coffee")).toBe(true);

    // Story sentence fallback finds context sentences containing the word
    const storyMatches = findStoryExampleSentences("kite", MOCK_STORY_PARTS);
    expect(storyMatches.length).toBeGreaterThan(0);
    expect(storyMatches[0]).toMatch(/kite/i);

    // Online fetch + localStorage cache + offline cache hit
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify([
          {
            word: "kite",
            phonetic: "/kaɪt/",
            meanings: [
              {
                partOfSpeech: "noun",
                definitions: [
                  {
                    definition: "A light frame covered with paper or cloth flown in the wind.",
                    example: "The boy flew his red kite on the hill.",
                  },
                ],
              },
            ],
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const foundOnline = await lookupOnlineDictionary("kite", {
      fetchImpl: mockFetch as unknown as typeof fetch,
      storage: window.localStorage,
      isOnline: true,
    });
    expect(foundOnline.status).toBe("found");
    if (foundOnline.status === "found") {
      expect(foundOnline.fromCache).toBe(false);
      expect(foundOnline.source).toBe("online dictionary");
      expect(foundOnline.entry.meanings[0]?.definitions[0]?.definition).toContain("light frame");
    }
    expect(window.localStorage.getItem(ONLINE_DICTIONARY_CACHE_KEY)).toContain("kite");
    expect(getCachedOnlineDictionaryEntry("kite")?.source).toBe("online dictionary");

    // Offline read uses cache without hitting network
    const offlineFetch = vi.fn();
    const cachedOffline = await lookupOnlineDictionary("kite", {
      fetchImpl: offlineFetch as unknown as typeof fetch,
      storage: window.localStorage,
      isOnline: false,
    });
    expect(cachedOffline.status).toBe("found");
    if (cachedOffline.status === "found") {
      expect(cachedOffline.fromCache).toBe(true);
      expect(cachedOffline.source).toBe("online dictionary");
    }
    expect(offlineFetch).not.toHaveBeenCalled();

    // Offline uncached word returns clean offline status
    const uncachedOffline = await lookupOnlineDictionary("notebook", {
      storage: window.localStorage,
      isOnline: false,
    });
    expect(uncachedOffline.status).toBe("offline");

    // 404 returns clean not_found status
    const notFoundFetch = vi.fn(async () => new Response("Not found", { status: 404 }));
    const notFoundRes = await lookupOnlineDictionary("qwertyzzzz", {
      fetchImpl: notFoundFetch as unknown as typeof fetch,
      storage: window.localStorage,
      isOnline: true,
    });
    expect(notFoundRes.status).toBe("not_found");
  });

  it("opens Word Detail drawer from Oxford & 350 lists, adds to My Words with proper source, and filters lists", async () => {
    renderWithRouter(<WordsHubPage />);

    // Switch to Oxford tab & filter
    const oxfordTabBtn = await screen.findByRole("button", { name: /^Oxford$/i });
    fireEvent.click(oxfordTabBtn);

    const oxfordSearch = await screen.findByLabelText("Search Oxford words");
    fireEvent.change(oxfordSearch, { target: { value: "smile" } });

    const smileCardBtn = await screen.findByRole("button", { name: /^smile\s+verb/i });
    fireEvent.click(smileCardBtn);

    const oxfordDialog = await screen.findByRole("dialog", { name: /Word detail: smile/i });
    expect(oxfordDialog).toHaveTextContent(/Found in: Words · Oxford/i);
    expect(oxfordDialog).toHaveTextContent(/A2/);
    expect(within(oxfordDialog).getByRole("button", { name: /^Listen$/i })).toBeInTheDocument();
    expect(within(oxfordDialog).getByRole("button", { name: /Say it/i })).toBeInTheDocument();
    expect(within(oxfordDialog).getByRole("button", { name: /Type it/i })).toBeInTheDocument();
    expect(within(oxfordDialog).getByRole("button", { name: /Quiz me/i })).toBeInTheDocument();

    fireEvent.click(within(oxfordDialog).getByRole("button", { name: /Add to My Words/i }));

    await waitFor(async () => {
      const saved = await localSimpleStore.listMyWords();
      const rec = saved.find((w) => w.word === "smile");
      expect(rec).toBeDefined();
      expect(rec?.status).toBe("New");
      expect(rec?.source.stepName).toBe("Words · Oxford");
      expect(formatWordSourceTag(rec!.source)).toBe("Found in: Words · Oxford");
    });

    fireEvent.click(
      within(oxfordDialog).getByRole("button", { name: /Close word detail drawer/i }),
    );

    // Switch to 350 List tab & filter with chip + search
    const list350TabBtn = screen.getByRole("button", { name: /350 List/i });
    fireEvent.click(list350TabBtn);

    const nounsChip = await screen.findByRole("button", { name: "Nouns 100" });
    fireEvent.click(nounsChip);
    const search350 = screen.getByLabelText("Search 350 list");
    fireEvent.change(search350, { target: { value: "teacher" } });

    const teacherCardBtn = await screen.findByRole("button", { name: /^teacher\s+noun/i });
    fireEvent.click(teacherCardBtn);

    const list350Dialog = await screen.findByRole("dialog", { name: /Word detail: teacher/i });
    expect(list350Dialog).toHaveTextContent(/Found in: Words · 350 list/i);
    expect(list350Dialog).toHaveTextContent(/Nouns 100/i);

    fireEvent.click(within(list350Dialog).getByRole("button", { name: /Add to My Words/i }));

    await waitFor(async () => {
      const saved = await localSimpleStore.listMyWords();
      const rec = saved.find((w) => w.word === "teacher");
      expect(rec).toBeDefined();
      expect(rec?.status).toBe("New");
      expect(rec?.source.stepName).toBe("Words · 350 list");
      expect(formatWordSourceTag(rec!.source)).toBe("Found in: Words · 350 list");
    });
  }, 15000);

  it("handles Look up online found, cached offline, and not-found inside Word Detail without crashing", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/kite")) {
        return new Response(
          JSON.stringify([
            {
              word: "kite",
              meanings: [
                {
                  partOfSpeech: "noun",
                  definitions: [
                    {
                      definition: "A flying toy pulled by a string.",
                      example: "We fly a kite on windy days.",
                    },
                  ],
                },
              ],
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    renderWithRouter(<WordsHubPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Oxford$/i }));

    const kiteBtn = await screen.findByRole("button", { name: /^kite\s+noun/i });
    fireEvent.click(kiteBtn);

    const dialog = await screen.findByRole("dialog", { name: /Word detail: kite/i });
    // Shows story example containing "kite" when not in local dictionary
    expect(dialog).toHaveTextContent(/red kite/i);

    const lookupBtn = within(dialog).getByRole("button", { name: /Look up online/i });
    fireEvent.click(lookupBtn);

    await waitFor(() => {
      expect(dialog).toHaveTextContent(/A flying toy pulled by a string\./i);
      expect(dialog).toHaveTextContent(/online dictionary/i);
    });

    // Close, go offline, reopen -> reads from cache cleanly without network call
    fireEvent.click(within(dialog).getByRole("button", { name: /Close word detail drawer/i }));
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    fetchSpy.mockClear();

    fireEvent.click(await screen.findByRole("button", { name: /^kite\s+noun/i }));
    const offlineCachedDialog = await screen.findByRole("dialog", { name: /Word detail: kite/i });
    expect(offlineCachedDialog).toHaveTextContent(/A flying toy pulled by a string\./i);
    expect(offlineCachedDialog).toHaveTextContent(/online dictionary/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Uncached word offline shows clean offline message on click without crashing
    fireEvent.click(
      within(offlineCachedDialog).getByRole("button", { name: /Close word detail drawer/i }),
    );
    const windowBtn = await screen.findByRole("button", { name: /^window\s+noun/i });
    fireEvent.click(windowBtn);
    const offlineDialog = await screen.findByRole("dialog", { name: /Word detail: window/i });
    fireEvent.click(within(offlineDialog).getByRole("button", { name: /Look up online/i }));
    expect(await within(offlineDialog).findByText(/You are offline/i)).toBeInTheDocument();
  }, 15000);

  it("opens Word Detail from My Words cards, Mistakes Bank cards, and tapped text words", async () => {
    const saved = createMyWordRecord({
      word: "coffee",
      pos: "noun",
      examples: ["I usually drink coffee in the morning."],
      source: {
        stageId: "my-first-day-p1",
        part: 1,
        stepName: "Pick words",
        sentenceText: "I usually drink coffee in the morning.",
      },
    });
    await localSimpleStore.upsertMyWord(saved);
    await localSimpleStore.recordMistake({
      kind: "word",
      prompt: 'Choose the word: "My teacher reads a ____ story."',
      userAnswer: "small",
      correctAnswer: "short",
      whyWrong: "Short means brief.",
      whyRight: "Use short before story.",
      why: "Short fits length here.",
      tip: "Check meaning.",
      ruleId: null,
      wordId: null,
      word: "short",
      stageId: "my-first-day-p1",
      sourceLabel: "Stage 1 · Word quiz",
    });

    // 1. Open from My Words card in WordsHubPage
    renderWithRouter(<WordsHubPage />);
    const coffeeBtn = await screen.findByRole("button", { name: /^coffee/i });
    fireEvent.click(coffeeBtn);
    const coffeeDialog = await screen.findByRole("dialog", { name: /Word detail: coffee/i });
    expect(coffeeDialog).toHaveTextContent(/A hot drink made from roasted beans/i);
    expect(coffeeDialog).toHaveTextContent(/local dictionary/i);
    cleanup();

    // 2. Open from MistakesBankPage card
    renderWithRouter(<MistakesBankPage />);
    const detailBtn = await screen.findByRole("button", { name: /Word details: short/i });
    fireEvent.click(detailBtn);
    expect(await screen.findByRole("dialog", { name: /Word detail: short/i })).toBeInTheDocument();
    cleanup();

    // 3. Open from tapped word in StageStep5ReadAndType bottom bar
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(920);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(520);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(860);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(320);

    const story = MOCK_STORY_PARTS[0]!;
    renderWithRouter(
      <SessionWorkspaceProvider value={{ setFooterState: () => {} }}>
        <StageStep5ReadAndType
          story={story}
          words350={MOCK_WORDS_350}
          oxford={MOCK_OXFORD_WORDS}
          myWords={[]}
          pickedWords={["morning"]}
          audioSpeed={1}
          showArabic={true}
          initialResume={{ step5Mode: "read", step5PageIndex: 0 }}
          onChangeSpeed={() => {}}
          onUpsertWord={async () => {}}
          onRecordMetrics={() => {}}
          onCompleteStep={() => {}}
        />
      </SessionWorkspaceProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /^morning$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^Details$/i }));
    expect(
      await screen.findByRole("dialog", { name: /Word detail: morning/i }),
    ).toBeInTheDocument();
  });
});
