import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { loadCatalog } from "@/lib/simple/data";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import type { CatalogItem } from "@/lib/simple/schemas";
import { shallowEqual, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

type LibraryFilter = "All" | "A1" | "A2" | "B1" | "B2" | "other";
const LIBRARY_PAGE_SIZE = 24;

const COVER_PALETTES = [
  { bg: "#10332e", hill: "#18463e" },
  { bg: "#271d38", hill: "#322449" },
  { bg: "#3a2915", hill: "#4c351c" },
  { bg: "#13293d", hill: "#1a3852" },
  { bg: "#3b1c26", hill: "#4d2432" },
  { bg: "#173322", hill: "#1f452e" },
];

export function filterCatalogItems(
  items: readonly CatalogItem[],
  filter: LibraryFilter,
): CatalogItem[] {
  if (filter === "other") {
    return items.filter((item) => item.type === "other");
  }
  const nonOther = items.filter((item) => item.type !== "other");
  if (filter === "All") return nonOther;
  return nonOther.filter((item) => item.level === filter);
}

export function LibraryPage() {
  const { uiLang: lang, completedStageIds } = useSimpleStoreSelector(
    (s) => ({
      uiLang: s.settings.uiLang,
      completedStageIds: s.progress.completedStageIds,
    }),
    shallowEqual,
  );
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [filter, setFilter] = useState<LibraryFilter>("All");
  const [visibleLimit, setVisibleLimit] = useState(LIBRARY_PAGE_SIZE);

  useEffect(() => {
    let active = true;
    void loadCatalog().then((items) => {
      if (active) setCatalog(items);
    });
    return () => {
      active = false;
    };
  }, []);

  const visibleItems = useMemo(() => filterCatalogItems(catalog, filter), [catalog, filter]);
  const pagedItems = useMemo(
    () => visibleItems.slice(0, visibleLimit),
    [visibleItems, visibleLimit],
  );

  const completedSet = useMemo(() => new Set(completedStageIds), [completedStageIds]);

  return (
    <div className="dh-fade-up space-y-6">
      <div className="flex flex-wrap gap-2">
        {(["All", "A1", "A2", "B1", "B2"] as const).map((lvl) => (
          <button
            key={lvl}
            type="button"
            dir={lvl === "All" && lang === "ar" ? "rtl" : "ltr"}
            data-active={filter === lvl}
            onClick={() => {
              setFilter(lvl);
              setVisibleLimit(LIBRARY_PAGE_SIZE);
            }}
            className="dh-simple-pill min-h-[40px] px-4 text-xs"
          >
            {lvl === "All" ? pickUi(UI_STRINGS.words.all, lang) : lvl}
          </button>
        ))}
        <button
          type="button"
          dir={lang === "ar" ? "rtl" : "ltr"}
          data-active={filter === "other"}
          onClick={() => {
            setFilter("other");
            setVisibleLimit(LIBRARY_PAGE_SIZE);
          }}
          className="dh-simple-pill min-h-[40px] px-4 text-xs"
        >
          {pickUi(UI_STRINGS.library.otherTab, lang)}
        </button>
      </div>

      <header dir={lang === "ar" ? "rtl" : "ltr"}>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl">
          {pickUi(UI_STRINGS.library.title, lang)}
        </h1>
      </header>

      {visibleItems.length === 0 ? (
        <div className="dh-simple-card p-6 text-sm text-[#a8a2a3]">
          No items match this filter yet.
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pagedItems.map((item, idx) => {
              const palette = COVER_PALETTES[idx % COVER_PALETTES.length]!;
              const coverSrc = resolveMediaUrl(item.coverUrl);
              const doneCount = item.parts.filter((p) => completedSet.has(p)).length;
              const totalParts = Math.max(1, item.parts.length);
              const pct = Math.round((doneCount / totalParts) * 100);

              return (
                <Link
                  key={item.id}
                  to="/library/$storyId"
                  params={{ storyId: item.id }}
                  className="group relative flex aspect-[16/10] flex-col justify-between overflow-hidden rounded-[20px] border border-[#2b2728] p-5 transition-transform hover:scale-[1.01]"
                  style={{ backgroundColor: palette.bg }}
                >
                  {coverSrc ? (
                    <img
                      src={coverSrc}
                      alt=""
                      aria-hidden="true"
                      width={640}
                      height={400}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                      <div
                        className="mx-auto mt-6 size-28 rounded-full opacity-90"
                        style={{
                          background:
                            "linear-gradient(180deg, rgba(255,180,84,0.85), rgba(255,180,84,0.18))",
                        }}
                      />
                      <div
                        className="absolute inset-x-0 bottom-0 h-20 rounded-t-[100%]"
                        style={{ backgroundColor: palette.hill }}
                      />
                    </div>
                  )}

                  {/* Dark gradient scrim for crisp AA legibility */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(15, 13, 14, 0.35), rgba(15, 13, 14, 0.82))",
                    }}
                  />

                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#0f0d0e]/75 px-3 py-1 text-xs font-bold text-[#2fd37a]">
                      {item.level ?? item.type.toUpperCase()}
                    </span>
                    {item.series && (
                      <span className="text-[11px] font-medium text-[#a8a2a3]">{item.series}</span>
                    )}
                  </div>

                  <div className="relative z-10 space-y-1">
                    <h2 className="text-xl font-extrabold text-[#f4f1f0] group-hover:text-[#2fd37a]">
                      {item.title}
                    </h2>
                    <p className="text-xs text-[#a8a2a3]">
                      Listen · Read · Type · {item.parts.length}{" "}
                      {item.parts.length === 1 ? "part" : "parts"}
                    </p>
                  </div>

                  {/* Bottom progress hairline */}
                  <div className="absolute inset-x-0 bottom-0 z-10 h-1 bg-black/35">
                    <div
                      className="dh-progress-fill h-full w-full bg-[#2fd37a]"
                      style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>

          {visibleItems.length > visibleLimit && (
            <button
              type="button"
              dir={lang === "ar" ? "rtl" : "ltr"}
              onClick={() => setVisibleLimit((v) => v + LIBRARY_PAGE_SIZE)}
              className="dh-simple-btn dh-simple-btn-surface"
            >
              {pickUi(UI_STRINGS.words.loadMore, lang)} ({visibleItems.length - visibleLimit})
            </button>
          )}
        </>
      )}

      <p className="text-xs text-[#a8a2a3]">
        Drop real cover images and audio into public/media to replace the fallback artwork.
      </p>
    </div>
  );
}
