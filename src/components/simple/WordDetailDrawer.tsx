import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, X } from "lucide-react";
import { audioManager } from "@/lib/simple/audio/audio-manager";
import { useEffectiveReducedMotion } from "@/lib/simple/motion";
import type { OxfordWord, Word350Entry } from "@/lib/simple/schemas";
import { shallowEqual, useSimpleStoreSelector } from "@/lib/simple/store/useSimpleStore";
import { WordPractice, type WordDetailSubject } from "@/components/simple/WordPractice";

interface WordDetailDrawerProps {
  subject: WordDetailSubject | null;
  onClose: () => void;
  words350?: readonly Word350Entry[];
  oxford?: readonly OxfordWord[];
}

export function WordDetailDrawer({ subject, onClose, words350, oxford }: WordDetailDrawerProps) {
  const { motion, myWords } = useSimpleStoreSelector(
    (s) => ({
      motion: s.settings.motion,
      myWords: s.myWords,
    }),
    shallowEqual,
  );
  const isReduced = useEffectiveReducedMotion(motion);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!subject) {
      setEntered(false);
      return;
    }

    if (typeof requestAnimationFrame === "function") {
      const raf = requestAnimationFrame(() => setEntered(true));
      return () => {
        cancelAnimationFrame(raf);
      };
    }

    const timer = setTimeout(() => setEntered(true), 0);
    return () => clearTimeout(timer);
  }, [subject]);

  useEffect(() => {
    if (!subject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        audioManager.stop();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [subject, onClose]);

  if (!subject) return null;

  const savedMatch = myWords.find(
    (w) => w.word.toLowerCase() === subject.word.trim().toLowerCase(),
  );

  const handleClose = () => {
    audioManager.stop();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Word detail: ${subject.word}`}
      data-motion={motion}
      className="dh-simple fixed inset-0 z-50 flex justify-end"
    >
      {/* Backdrop scrim (desktop drawer backdrop) */}
      <button
        type="button"
        aria-label="Close word detail"
        onClick={handleClose}
        className={`dh-drawer-scrim fixed inset-0 bg-black/75 ${
          entered ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Panel: full-page on mobile (< md), 240ms slide-in side drawer (or 150ms opacity fade when reduced) */}
      <div
        data-testid="word-detail-drawer-panel"
        className={`dh-drawer-panel dh-stage-root relative z-10 flex h-full w-full flex-col overflow-x-hidden overflow-y-auto bg-[#0f0d0e] md:w-[580px] md:border-l md:border-[#2b2728] lg:w-[640px] ${
          isReduced
            ? entered
              ? "opacity-100"
              : "opacity-0"
            : entered
              ? "translate-x-0"
              : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#2b2728] px-5 py-4">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-[10px] px-2 text-xs font-semibold text-[#a8a2a3] hover:bg-[#1b1819] hover:text-[#f4f1f0]"
          >
            <ArrowLeft className="size-4 md:hidden" aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            {savedMatch && (
              <Link
                to="/words/my/$wordId"
                params={{ wordId: savedMatch.id }}
                onClick={handleClose}
                className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span>Full page</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close word detail drawer"
              className="flex size-10 items-center justify-center rounded-[10px] border border-[#2b2728] bg-[#1b1819] text-[#a8a2a3] hover:text-[#f4f1f0]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <WordPractice subject={subject} layout="drawer" words350={words350} oxford={oxford} />
        </div>
      </div>
    </div>
  );
}
