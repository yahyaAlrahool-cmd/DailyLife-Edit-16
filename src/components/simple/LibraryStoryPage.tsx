import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { loadCatalog, loadStoryPart } from "@/lib/simple/data";
import { estimateTtsTimeline } from "@/lib/simple/subtitle-timing";
import { formatMmSs } from "@/lib/simple/session-timer";
import type { CatalogItem, StoryPart } from "@/lib/simple/schemas";
import { logActivity } from "@/lib/simple/activity/logger";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import { UI_STRINGS, pickUi } from "@/content/simple/ui-strings";

export function LibraryStoryPage({ storyId }: { storyId: string }) {
  const { progress, settings } = useSimpleStore();
  const lang = settings.uiLang;
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [partsById, setPartsById] = useState<Record<string, StoryPart>>({});

  useEffect(() => {
    let active = true;
    void loadCatalog().then(async (all) => {
      if (!active) return;
      const found = all.find((c) => c.id === storyId) ?? all[0] ?? null;
      setItem(found);
      if (found) {
        logActivity({
          type: "library_story_opened",
          area: "reading",
          route: `/library/story/${found.id}`,
          storyId: found.id,
          storyTitle: found.title,
        });
      }
      if (found && found.parts.length > 0) {
        const loaded = await Promise.all(
          found.parts.map((id) => loadStoryPart(id).catch(() => null)),
        );
        if (!active) return;
        const map: Record<string, StoryPart> = {};
        loaded.forEach((p) => {
          if (p) map[p.id] = p;
        });
        setPartsById(map);
      }
    });
    return () => {
      active = false;
    };
  }, [storyId]);

  const completedSet = useMemo(
    () => new Set(progress.completedStageIds),
    [progress.completedStageIds],
  );

  if (!item) {
    return <div className="dh-simple-card p-6 text-xs text-[#a8a2a3]">Loading story parts...</div>;
  }

  const totalParts = item.parts.length;
  const firstUnfinishedIdx = item.parts.findIndex((p) => !completedSet.has(p));
  const currentIdx = firstUnfinishedIdx === -1 ? Math.max(0, totalParts - 1) : firstUnfinishedIdx;

  return (
    <div className="dh-fade-up space-y-6">
      <Link
        to="/library"
        dir={lang === "ar" ? "rtl" : "ltr"}
        className="inline-flex items-center gap-2 text-xs font-semibold text-[#a8a2a3] hover:text-[#f4f1f0]"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        <span>{pickUi(UI_STRINGS.library.backToLibrary, lang)}</span>
      </Link>

      <header className="space-y-1.5">
        <p dir={lang === "ar" ? "rtl" : "ltr"} className="text-xs font-semibold text-[#2fd37a]">
          {pickUi(UI_STRINGS.library.partsTitle, lang)}
        </p>
        <h1
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="text-3xl font-extrabold tracking-tight text-[#f4f1f0] sm:text-4xl"
        >
          {pickUi(UI_STRINGS.library.longStoriesHeadline, lang)}
        </h1>
        <p className="text-sm text-[#a8a2a3]">
          {item.title} · {totalParts} {totalParts === 1 ? "part" : "parts"}. Each part is one stage,
          cut cleanly at a paragraph end.
        </p>
      </header>

      {/* Segmented horizontal progress track */}
      <div className="flex gap-1.5" aria-label={`Progress: ${currentIdx} of ${totalParts} parts`}>
        {item.parts.map((partId, idx) => {
          const isDone = completedSet.has(partId);
          const isNow = idx === currentIdx && !isDone;
          return (
            <div
              key={`${partId}-${idx}`}
              className={`h-2 flex-1 rounded-full ${
                isDone ? "bg-[#2fd37a]" : isNow ? "bg-[#f4f1f0]" : "bg-[#231f21]"
              }`}
            />
          );
        })}
      </div>

      {/* Parts Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {item.parts.map((partId, idx) => {
          const isDone = completedSet.has(partId);
          const isNow = idx === currentIdx && !isDone;
          const unlocked = progress.devUnlockAllStages || isDone || idx <= currentIdx;
          const statusLabel = isDone
            ? pickUi(UI_STRINGS.library.done, lang)
            : isNow
              ? pickUi(UI_STRINGS.library.now, lang)
              : unlocked
                ? "Open"
                : pickUi(UI_STRINGS.library.locked, lang);

          const part = partsById[partId];
          const sentenceCount = part?.sentences.length ?? 13;
          const newWordsCount = part ? new Set(part.sentences.flatMap((s) => s.newWords)).size : 8;
          const estSec = part
            ? (part.durationSec ??
              estimateTtsTimeline(part.sentences, settings.audioSpeed).totalDurationSec)
            : 0;

          const cardInner = (
            <div
              className={`dh-simple-card flex h-full flex-col justify-between gap-3 p-4 ${
                isNow ? "border-[#2fd37a]" : !unlocked ? "opacity-60" : "hover:bg-[#231f21]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-extrabold text-[#f4f1f0]">Part {idx + 1}</span>
                <span
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  className={`text-xs font-bold ${
                    isDone || isNow ? "text-[#2fd37a]" : "text-[#5d5658]"
                  }`}
                >
                  {statusLabel}
                </span>
              </div>
              <p className="dh-simple-tabular text-xs text-[#a8a2a3]">
                {estSec > 0 ? `${formatMmSs(estSec)} audio · ` : ""}
                {sentenceCount} sentences · {newWordsCount} new words
              </p>
            </div>
          );

          if (!unlocked) {
            return <div key={`${partId}-${idx}`}>{cardInner}</div>;
          }

          return (
            <Link
              key={`${partId}-${idx}`}
              to="/learn/session/$stageId"
              params={{ stageId: partId }}
              className="block"
            >
              {cardInner}
            </Link>
          );
        })}
      </div>

      {/* Chapters grouping if provided */}
      {item.chapters && item.chapters.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-sm font-bold text-[#f4f1f0]">Chapters</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {item.chapters.map((ch) => (
              <div key={ch.title} className="dh-simple-card space-y-1 p-4">
                <p className="text-sm font-bold text-[#f4f1f0]">{ch.title}</p>
                <p className="text-xs text-[#a8a2a3]">{ch.partIds.length} part(s)</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="text-xs text-[#a8a2a3]">
        Parts unlock in order. Finish a part and you can stop or go on to the next. A 6-hour day
        simply runs several parts. Long books are also grouped into chapters.
      </p>
    </div>
  );
}
