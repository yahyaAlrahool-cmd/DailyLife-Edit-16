import type { ArabicSource } from "@/lib/simple/arabic";

interface ArabicTextProps {
  text: string;
  source?: ArabicSource;
  fontSizePx?: number;
  className?: string;
  muted?: boolean;
}

export function ArabicText({
  text,
  source = "verified",
  fontSizePx,
  className = "",
  muted = false,
}: ArabicTextProps) {
  const scaledPx = fontSizePx ? Math.round(fontSizePx * 1.1) : undefined;

  return (
    <div dir="rtl" className={`dh-ar flex items-baseline gap-2 ${className}`}>
      <p
        style={scaledPx ? { fontSize: `${scaledPx}px` } : undefined}
        className={`font-medium leading-[1.8] ${muted ? "text-[#a8a2a3]" : "text-[#f4f1f0]"}`}
      >
        {text}
      </p>
      {source === "draft" && (
        <span
          dir="ltr"
          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#5d5658]"
        >
          draft
        </span>
      )}
    </div>
  );
}
