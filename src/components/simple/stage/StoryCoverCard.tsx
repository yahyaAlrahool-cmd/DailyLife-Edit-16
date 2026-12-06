import type { StoryPart } from "@/lib/simple/schemas";
import { resolveMediaUrl } from "@/lib/simple/media-and-mock";
import { UI_STRINGS, pickUi, type UiLang } from "@/content/simple/ui-strings";

interface StoryCoverCardProps {
  story: StoryPart;
  uiLang?: UiLang;
  coverSrc?: string | null;
  variant?: "listen" | "write";
  className?: string;
}

export function StoryCoverCard({
  story,
  uiLang = "en",
  coverSrc: coverSrcProp,
  variant = "listen",
  className = "",
}: StoryCoverCardProps) {
  const coverSrc =
    coverSrcProp !== undefined
      ? coverSrcProp
      : resolveMediaUrl(story.coverUrl ?? story.pages[0]?.imageUrl);

  const isWrite = variant === "write";
  const frameClass = isWrite
    ? "relative flex h-[156px] w-full flex-col justify-between overflow-hidden rounded-[22px] border border-[#2b2728] bg-[#164a41] p-4 sm:h-[180px] lg:h-[390px] lg:w-[244px] lg:rounded-[26px] lg:p-5"
    : "relative flex min-h-[160px] w-full flex-col justify-between overflow-hidden rounded-[24px] border border-[#2b2728] bg-[#164a41] p-5 lg:h-[clamp(300px,54vh,480px)] lg:p-6";

  const titleClass = isWrite
    ? "text-lg font-extrabold leading-tight text-[#f4f1f0] lg:text-[20px]"
    : "text-xl font-extrabold text-[#f4f1f0] lg:text-2xl";

  return (
    <div
      data-testid="story-cover-card"
      dir={uiLang === "ar" ? "rtl" : "ltr"}
      className={`${frameClass} ${className}`.trim()}
    >
      {coverSrc ? (
        <>
          <img
            src={coverSrc}
            alt=""
            aria-hidden="true"
            width={640}
            height={480}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background: "linear-gradient(180deg, rgba(15, 13, 14, 0.16), rgba(15, 13, 14, 0.88))",
            }}
          />
        </>
      ) : (
        <>
          <div className="mx-auto mt-4 size-16 rounded-full bg-[#ffb454]" aria-hidden="true" />
          <div className="-mx-6 -mb-6 h-28 rounded-t-full bg-[#217a65]/80" aria-hidden="true" />
        </>
      )}
      <div className="relative z-10 mt-auto space-y-1 pt-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[#2fd37a]">
          {story.level} · {pickUi(UI_STRINGS.listen.partLabel, uiLang)} {story.partNumber}
        </p>
        <p className={titleClass}>{story.title}</p>
        <p className="text-xs text-[#a8a2a3]">
          {story.sentences.length} {pickUi(UI_STRINGS.listen.sentencesLabel, uiLang)}
        </p>
      </div>
    </div>
  );
}
