import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { RotateCcw, Undo2 } from "lucide-react";
import type { MotionSetting } from "@/lib/simple/schemas";
import { resolveIsReducedMotion, useEffectiveReducedMotion } from "@/lib/simple/motion";
import {
  checkBuilderAnswer,
  createBuilderState,
  getChipMap,
  keyboardMoveChip,
  moveOrInsertToAnswerSlot,
  removeChipFromAnswer,
  resetBuilder,
  tapBankChip,
  undoBuilder,
  type BuilderCheckMode,
  type BuilderCheckResult,
  type BuilderState,
} from "@/lib/simple/drag-reorder";

export interface DraggableWordBuilderProps {
  tokens: readonly string[];
  expectedTokens: readonly string[];
  mode: BuilderCheckMode;
  checked: boolean;
  motion?: MotionSetting;
  reduceMotion?: boolean;
  /** Neutral exam mode: saves answer cleanly without revealing correct/wrong tokens or feedback box. */
  examMode?: boolean;
  onCheckResult: (result: BuilderCheckResult) => void;
}

interface ActivePointerDrag {
  chipId: string;
  label: string;
  source: "bank" | "answer";
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  started: boolean;
  rafId: number | null;
  targetZone: "answer" | "bank" | null;
  targetSlot: number;
}

const DRAG_THRESHOLD_PX = 5;

export function DraggableWordBuilder({
  tokens,
  expectedTokens,
  mode,
  checked,
  motion,
  reduceMotion,
  examMode = false,
  onCheckResult,
}: DraggableWordBuilderProps) {
  const [state, setState] = useState<BuilderState>(() => createBuilderState(tokens));
  const [draggingChipId, setDraggingChipId] = useState<string | null>(null);
  const [hoverZone, setHoverZone] = useState<"answer" | "bank" | null>(null);
  const [hoverSlot, setHoverSlot] = useState<number>(0);
  const [draggingDims, setDraggingDims] = useState<{
    width: number;
    height: number;
    label: string;
  } | null>(null);

  const [keyboardGrabbedId, setKeyboardGrabbedId] = useState<string | null>(null);
  const keyboardOriginSnapshotRef = useRef<BuilderState | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [lastResult, setLastResult] = useState<BuilderCheckResult | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const storeReduced = useEffectiveReducedMotion(motion, containerRef);
  const isReduced = reduceMotion !== undefined ? reduceMotion : storeReduced;
  const answerRowRef = useRef<HTMLDivElement | null>(null);
  const bankRowRef = useRef<HTMLDivElement | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const chipNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const settleChipIdRef = useRef<string | null>(null);
  const focusChipAfterRenderRef = useRef<string | null>(null);
  const suppressClickChipRef = useRef<string | null>(null);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragListenersCleanupRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const dragRef = useRef<ActivePointerDrag | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Reset cleanly if exercise tokens change
  const tokensKey = useMemo(() => tokens.join("\u0000"), [tokens]);
  useEffect(() => {
    setState(createBuilderState(tokens));
    setDraggingChipId(null);
    setHoverZone(null);
    setHoverSlot(0);
    setDraggingDims(null);
    setKeyboardGrabbedId(null);
    keyboardOriginSnapshotRef.current = null;
    setLastResult(null);
    setAnnouncement("");
    prevRectsRef.current.clear();
  }, [tokensKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const chipMap = useMemo(() => getChipMap(state), [state]);

  const registerChipNode = useCallback((chipId: string, node: HTMLButtonElement | null) => {
    if (node) {
      chipNodesRef.current.set(chipId, node);
    } else {
      chipNodesRef.current.delete(chipId);
    }
  }, []);

  const snapshotAllChipRects = useCallback(() => {
    const rects = new Map<string, DOMRect>();
    chipNodesRef.current.forEach((node, id) => {
      if (node.isConnected) {
        rects.set(id, node.getBoundingClientRect());
      }
    });
    prevRectsRef.current = rects;
  }, []);

  // FLIP animation (GPU transform only, 180-220ms neighbors, 150ms dropped settle)
  useLayoutEffect(() => {
    if (focusChipAfterRenderRef.current) {
      const targetId = focusChipAfterRenderRef.current;
      focusChipAfterRenderRef.current = null;
      chipNodesRef.current.get(targetId)?.focus();
    }

    const shouldReduceFlip = resolveIsReducedMotion({
      ...(motion !== undefined ? { motion } : {}),
      ...(reduceMotion !== undefined ? { reduceMotion } : {}),
      element: containerRef.current,
    });
    if (isReduced || shouldReduceFlip) {
      prevRectsRef.current.clear();
      settleChipIdRef.current = null;
      return;
    }

    const prevRects = prevRectsRef.current;
    if (prevRects.size === 0) return;

    const settledId = settleChipIdRef.current;
    settleChipIdRef.current = null;

    const animations: Array<{ el: HTMLButtonElement; duration: number }> = [];

    chipNodesRef.current.forEach((el, id) => {
      if (id === draggingChipId) return;
      const prev = prevRects.get(id);
      if (!prev) return;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      el.style.transition = "none";
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      animations.push({ el, duration: id === settledId ? 150 : 200 });
    });

    prevRectsRef.current = new Map();

    if (animations.length === 0) return;

    // Force single layout read before starting transform transitions
    if (animations[0]) {
      void animations[0].el.getBoundingClientRect();
    }

    for (const item of animations) {
      item.el.style.transition = `transform ${item.duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      item.el.style.transform = "translate3d(0, 0, 0)";
    }
  }, [
    state.answerIds,
    state.bankIds,
    hoverZone,
    hoverSlot,
    draggingChipId,
    isReduced,
    motion,
    reduceMotion,
  ]);

  const computeDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      draggedId: string,
    ): { zone: "answer" | "bank"; slot: number } => {
      const answerEl = answerRowRef.current;
      const bankEl = bankRowRef.current;

      const answerRect = answerEl?.getBoundingClientRect();
      const bankRect = bankEl?.getBoundingClientRect();

      const inAnswer =
        answerRect &&
        clientX >= answerRect.left - 24 &&
        clientX <= answerRect.right + 24 &&
        clientY >= answerRect.top - 24 &&
        clientY <= answerRect.bottom + 24;

      const inBank =
        bankRect &&
        clientX >= bankRect.left - 20 &&
        clientX <= bankRect.right + 20 &&
        clientY >= bankRect.top - 16 &&
        clientY <= bankRect.bottom + 32;

      if (inBank && !inAnswer) {
        return { zone: "bank", slot: 0 };
      }

      if (
        inAnswer ||
        (answerRect && bankRect && clientY <= (answerRect.bottom + bankRect.top) / 2)
      ) {
        const answerIds = stateRef.current.answerIds;
        let slot = answerIds.length;
        let bestRowMatched = false;
        let minRowDist = Number.POSITIVE_INFINITY;

        // First pick closest visual row, then horizontal insertion point
        const candidates: Array<{ idx: number; rect: DOMRect }> = [];
        for (let i = 0; i < answerIds.length; i++) {
          const id = answerIds[i]!;
          if (id === draggedId) continue;
          const node = chipNodesRef.current.get(id);
          if (!node) continue;
          const r = node.getBoundingClientRect();
          candidates.push({ idx: i, rect: r });
          const rowCenterY = r.top + r.height / 2;
          const rowDist = Math.abs(clientY - rowCenterY);
          if (rowDist < minRowDist) minRowDist = rowDist;
        }

        for (const item of candidates) {
          const rowCenterY = item.rect.top + item.rect.height / 2;
          if (Math.abs(clientY - rowCenterY) <= minRowDist + item.rect.height * 0.6) {
            bestRowMatched = true;
            const midX = item.rect.left + item.rect.width / 2;
            if (clientX < midX) {
              slot = item.idx;
              break;
            }
          } else if (bestRowMatched) {
            slot = item.idx;
            break;
          }
        }
        return { zone: "answer", slot };
      }

      return { zone: "bank", slot: 0 };
    },
    [],
  );

  const detachDragListeners = useCallback(() => {
    if (dragListenersCleanupRef.current) {
      dragListenersCleanupRef.current();
      dragListenersCleanupRef.current = null;
    }
  }, []);

  const cleanupDragVisuals = useCallback(() => {
    detachDragListeners();
    const drag = dragRef.current;
    if (drag?.rafId !== null && drag?.rafId !== undefined) {
      cancelAnimationFrame(drag.rafId);
    }
    dragRef.current = null;
    if (ghostRef.current) {
      ghostRef.current.style.transform = "translate3d(-9999px, -9999px, 0)";
    }
    if (!mountedRef.current) return;
    setDraggingChipId(null);
    setHoverZone(null);
    setHoverSlot(0);
    setDraggingDims(null);
  }, [detachDragListeners]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detachDragListeners();
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
      if (dragRef.current?.rafId !== null && dragRef.current?.rafId !== undefined) {
        cancelAnimationFrame(dragRef.current.rafId);
      }
      dragRef.current = null;
    };
  }, [detachDragListeners]);

  const attachDragListeners = useCallback(() => {
    if (typeof window === "undefined") return;
    detachDragListeners();

    const updateGhostFrame = () => {
      const drag = dragRef.current;
      if (!drag) return;
      drag.rafId = null;

      if (ghostRef.current && drag.started) {
        const x = drag.lastX - drag.offsetX;
        const y = drag.lastY - drag.offsetY;
        ghostRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.05) rotate(2deg)`;
      }

      if (drag.started) {
        const nextTarget = computeDropTarget(drag.lastX, drag.lastY, drag.chipId);
        if (nextTarget.zone !== drag.targetZone || nextTarget.slot !== drag.targetSlot) {
          drag.targetZone = nextTarget.zone;
          drag.targetSlot = nextTarget.slot;
          snapshotAllChipRects();
          setHoverZone(nextTarget.zone);
          setHoverSlot(nextTarget.slot);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const pid = e.pointerId ?? 0;
      if (!drag || pid !== drag.pointerId) return;

      drag.lastX = e.clientX;
      drag.lastY = e.clientY;

      if (!drag.started) {
        const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
        if (dist < DRAG_THRESHOLD_PX) return;

        drag.started = true;
        suppressClickChipRef.current = drag.chipId;
        const initialTarget = computeDropTarget(e.clientX, e.clientY, drag.chipId);
        drag.targetZone = initialTarget.zone;
        drag.targetSlot = initialTarget.slot;

        snapshotAllChipRects();
        setDraggingChipId(drag.chipId);
        setHoverZone(initialTarget.zone);
        setHoverSlot(initialTarget.slot);
        setDraggingDims({ width: drag.width, height: drag.height, label: drag.label });
      }

      if (drag.rafId === null) {
        drag.rafId = requestAnimationFrame(updateGhostFrame);
      }
    };

    const onPointerFinish = (e: PointerEvent) => {
      const drag = dragRef.current;
      const pid = e.pointerId ?? 0;
      if (!drag || pid !== drag.pointerId) return;

      const wasStarted = drag.started;
      const chipId = drag.chipId;
      const finalTarget = computeDropTarget(e.clientX, e.clientY, chipId);

      if (wasStarted) {
        // Seed FLIP prevRect for settled chip from the ghost's current box
        snapshotAllChipRects();
        if (ghostRef.current) {
          prevRectsRef.current.set(chipId, ghostRef.current.getBoundingClientRect());
          settleChipIdRef.current = chipId;
        }

        if (finalTarget.zone === "answer") {
          setState((prev) => moveOrInsertToAnswerSlot(prev, chipId, finalTarget.slot));
          setAnnouncement(`Placed ${drag.label}`);
        } else {
          setState((prev) => removeChipFromAnswer(prev, chipId));
          setAnnouncement(`Returned ${drag.label} to bank`);
        }

        // Clear click suppression after browser click tick
        if (suppressClickTimerRef.current !== null) {
          clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = setTimeout(() => {
          suppressClickTimerRef.current = null;
          if (suppressClickChipRef.current === chipId) {
            suppressClickChipRef.current = null;
          }
        }, 0);
      }

      cleanupDragVisuals();
    };

    const onEscapeDrag = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragRef.current?.started) {
        e.preventDefault();
        cleanupDragVisuals();
        setAnnouncement("Drag cancelled");
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerFinish);
    window.addEventListener("pointercancel", onPointerFinish);
    window.addEventListener("keydown", onEscapeDrag);
    dragListenersCleanupRef.current = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerFinish);
      window.removeEventListener("pointercancel", onPointerFinish);
      window.removeEventListener("keydown", onEscapeDrag);
    };
  }, [cleanupDragVisuals, computeDropTarget, detachDragListeners, snapshotAllChipRects]);

  const startPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    chipId: string,
    label: string,
    source: "bank" | "answer",
  ) => {
    if (checked || e.button > 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      chipId,
      label,
      source,
      pointerId: e.pointerId ?? 0,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      started: false,
      rafId: null,
      targetZone: null,
      targetSlot: 0,
    };
    attachDragListeners();
  };

  const handleChipTap = (chipId: string, label: string, source: "bank" | "answer") => {
    if (checked) return;
    if (suppressClickChipRef.current === chipId) {
      suppressClickChipRef.current = null;
      return;
    }
    snapshotAllChipRects();
    if (source === "bank") {
      setState((prev) => tapBankChip(prev, chipId));
      setAnnouncement(`Added ${label}`);
    } else {
      setState((prev) => removeChipFromAnswer(prev, chipId));
      setAnnouncement(`Returned ${label} to bank`);
    }
  };

  const handleChipKeyDown = (
    e: ReactKeyboardEvent<HTMLButtonElement>,
    chipId: string,
    label: string,
  ) => {
    if (checked) return;

    const isGrabbed = keyboardGrabbedId === chipId;

    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (isGrabbed) {
        setKeyboardGrabbedId(null);
        keyboardOriginSnapshotRef.current = null;
        setAnnouncement(`Dropped ${label}`);
      } else {
        keyboardOriginSnapshotRef.current = stateRef.current;
        snapshotAllChipRects();
        setKeyboardGrabbedId(chipId);
        // Move bank chip into answer row on pickup so ArrowLeft/Right immediately position it
        if (stateRef.current.bankIds.includes(chipId)) {
          const next = keyboardMoveChip(stateRef.current, chipId, "to_answer");
          setState(next);
          focusChipAfterRenderRef.current = chipId;
          setAnnouncement(
            `Picked up ${label}. Position ${next.answerIds.length} of ${next.answerIds.length}. Use Arrow keys to move, Space or Enter to drop, Escape to cancel.`,
          );
        } else {
          const idx = stateRef.current.answerIds.indexOf(chipId);
          setAnnouncement(
            `Picked up ${label}. Position ${idx + 1} of ${stateRef.current.answerIds.length}. Use Arrow keys to move, Space or Enter to drop, Escape to cancel.`,
          );
        }
      }
      return;
    }

    if (!isGrabbed) return;

    if (e.key === "Escape") {
      e.preventDefault();
      snapshotAllChipRects();
      if (keyboardOriginSnapshotRef.current) {
        setState(keyboardOriginSnapshotRef.current);
      }
      setKeyboardGrabbedId(null);
      keyboardOriginSnapshotRef.current = null;
      focusChipAfterRenderRef.current = chipId;
      setAnnouncement(`Cancelled moving ${label}`);
      return;
    }

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      snapshotAllChipRects();
      const next = keyboardMoveChip(stateRef.current, chipId, "left");
      setState(next);
      focusChipAfterRenderRef.current = chipId;
      const pos = next.answerIds.indexOf(chipId) + 1;
      if (pos > 0) {
        setAnnouncement(`Moved ${label} to position ${pos} of ${next.answerIds.length}`);
      }
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      snapshotAllChipRects();
      const next = keyboardMoveChip(stateRef.current, chipId, "right");
      setState(next);
      focusChipAfterRenderRef.current = chipId;
      const pos = next.answerIds.indexOf(chipId) + 1;
      if (pos > 0) {
        setAnnouncement(`Moved ${label} to position ${pos} of ${next.answerIds.length}`);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      snapshotAllChipRects();
      const next = keyboardMoveChip(stateRef.current, chipId, "to_bank");
      setState(next);
      setKeyboardGrabbedId(null);
      keyboardOriginSnapshotRef.current = null;
      focusChipAfterRenderRef.current = chipId;
      setAnnouncement(`Returned ${label} to bank`);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      snapshotAllChipRects();
      const next = keyboardMoveChip(stateRef.current, chipId, "to_answer");
      setState(next);
      focusChipAfterRenderRef.current = chipId;
      const pos = next.answerIds.indexOf(chipId) + 1;
      setAnnouncement(`Moved ${label} to position ${pos} of ${next.answerIds.length}`);
    }
  };

  const handleCheck = () => {
    if (checked || state.answerIds.length === 0) return;
    setKeyboardGrabbedId(null);
    const result = checkBuilderAnswer(state, expectedTokens, mode);
    setLastResult(result);
    onCheckResult(result);
  };

  const handleReset = () => {
    if (checked) return;
    snapshotAllChipRects();
    setKeyboardGrabbedId(null);
    setLastResult(null);
    setState((prev) => resetBuilder(prev));
    setAnnouncement("Cleared answer");
  };

  const handleUndo = () => {
    if (checked || state.history.length === 0) return;
    snapshotAllChipRects();
    setKeyboardGrabbedId(null);
    setState((prev) => undoBuilder(prev));
    setAnnouncement("Undid last move");
  };

  const chipSizeClass =
    mode === "letters"
      ? "min-h-[48px] min-w-[46px] px-3.5 text-lg font-extrabold"
      : "min-h-[48px] px-4 text-base font-bold";

  // Insert placeholder inside visible answer chips at hoverSlot
  const renderAnswerContent = () => {
    const visibleIds = state.answerIds.filter((id) => id !== draggingChipId);
    const showPlaceholder = draggingChipId !== null && hoverZone === "answer";

    if (visibleIds.length === 0 && !showPlaceholder) {
      return (
        <span className="text-sm text-[#5d5658]">
          {mode === "letters"
            ? "Drag or tap letters into the answer..."
            : "Drag or tap words in the right order..."}
        </span>
      );
    }

    // Clamp placeholder index based on original answer index
    const nodes: React.ReactNode[] = [];
    let placeholderPlaced = false;

    visibleIds.forEach((chipId, visibleIdx) => {
      const originalIdx = state.answerIds.indexOf(chipId);
      if (showPlaceholder && !placeholderPlaced && hoverSlot <= originalIdx) {
        placeholderPlaced = true;
        nodes.push(
          <span
            key="dnd-placeholder"
            aria-hidden="true"
            style={{
              width: draggingDims ? `${Math.max(46, draggingDims.width)}px` : "64px",
              height: draggingDims ? `${Math.max(44, draggingDims.height)}px` : "48px",
            }}
            className="inline-block rounded-full border-2 border-dashed border-[#2fd37a] bg-[#2fd37a]/10"
          />,
        );
      }

      const chip = chipMap.get(chipId);
      if (!chip) return;
      const isGrabbed = keyboardGrabbedId === chip.id;
      const checkedToken = lastResult?.tokenResults[visibleIdx];
      const chipColor =
        !examMode && checked && checkedToken
          ? checkedToken.isWrong
            ? "border-[#ff5d5d] bg-[#ff5d5d]/20 text-[#ff5d5d]"
            : "border-[#2fd37a] bg-[#2fd37a] text-[#072213]"
          : isGrabbed
            ? "border-[#f4f1f0] bg-[#2fd37a] text-[#072213] ring-2 ring-[#f4f1f0]"
            : examMode
              ? "border-[#2fd37a] bg-[#1b1819] text-[#f4f1f0]"
              : "border-[#2fd37a] bg-[#2fd37a] text-[#072213]";

      nodes.push(
        <button
          key={chip.id}
          ref={(el) => registerChipNode(chip.id, el)}
          type="button"
          disabled={checked}
          aria-grabbed={isGrabbed}
          data-dh-dnd-chip={chip.id}
          data-dh-dnd-grabbed={isGrabbed ? "true" : undefined}
          onPointerDown={(e) => startPointerDown(e, chip.id, chip.label, "answer")}
          onClick={() => handleChipTap(chip.id, chip.label, "answer")}
          onKeyDown={(e) => handleChipKeyDown(e, chip.id, chip.label)}
          className={`dh-dnd-chip inline-flex items-center justify-center rounded-full border transition-colors ${chipSizeClass} ${chipColor}`}
        >
          {chip.label}
        </button>,
      );
    });

    if (showPlaceholder && !placeholderPlaced) {
      nodes.push(
        <span
          key="dnd-placeholder"
          aria-hidden="true"
          style={{
            width: draggingDims ? `${Math.max(46, draggingDims.width)}px` : "64px",
            height: draggingDims ? `${Math.max(44, draggingDims.height)}px` : "48px",
          }}
          className="inline-block rounded-full border-2 border-dashed border-[#2fd37a] bg-[#2fd37a]/10"
        />,
      );
    }

    return nodes;
  };

  return (
    <div
      ref={containerRef}
      className="flex w-full flex-col gap-4"
      data-dh-dnd-grabbed={keyboardGrabbedId ? "true" : undefined}
    >
      {/* Screen reader live announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Floating dragged ghost following pointer via RAF transform */}
      <div
        ref={ghostRef}
        aria-hidden="true"
        data-dragging={draggingChipId ? "true" : undefined}
        style={{
          transform: "translate3d(-9999px, -9999px, 0)",
          opacity: draggingChipId ? 1 : 0,
        }}
        className={`dh-dnd-ghost inline-flex items-center justify-center rounded-full border border-[#2fd37a] bg-[#2fd37a] text-[#072213] shadow-2xl ${chipSizeClass}`}
      >
        {draggingDims?.label ?? ""}
      </div>

      {/* Answer Drop Row */}
      <div
        ref={answerRowRef}
        data-testid="dnd-answer-row"
        className={`dh-simple-card flex min-h-[76px] flex-wrap items-center gap-2.5 p-4 transition-colors ${
          hoverZone === "answer" ? "border-[#2fd37a]" : ""
        }`}
      >
        {renderAnswerContent()}
      </div>

      {/* Wrapping Bank */}
      <div
        ref={bankRowRef}
        data-testid="dnd-bank-row"
        className={`flex min-h-[60px] flex-wrap items-center gap-2.5 rounded-[16px] border p-3 transition-colors ${
          hoverZone === "bank" ? "border-[#ffb454]/60 bg-[#1b1819]" : "border-transparent"
        }`}
      >
        {state.bankIds.map((chipId) => {
          if (chipId === draggingChipId) {
            return (
              <span
                key={`bank-ph-${chipId}`}
                aria-hidden="true"
                style={{
                  width: draggingDims ? `${Math.max(46, draggingDims.width)}px` : "60px",
                  height: draggingDims ? `${Math.max(44, draggingDims.height)}px` : "48px",
                }}
                className="inline-block rounded-full border border-dashed border-[#2b2728] bg-[#1b1819]/60"
              />
            );
          }
          const chip = chipMap.get(chipId);
          if (!chip) return null;
          const isGrabbed = keyboardGrabbedId === chip.id;

          return (
            <button
              key={chip.id}
              ref={(el) => registerChipNode(chip.id, el)}
              type="button"
              disabled={checked}
              aria-grabbed={isGrabbed}
              data-dh-dnd-chip={chip.id}
              data-dh-dnd-grabbed={isGrabbed ? "true" : undefined}
              onPointerDown={(e) => startPointerDown(e, chip.id, chip.label, "bank")}
              onClick={() => handleChipTap(chip.id, chip.label, "bank")}
              onKeyDown={(e) => handleChipKeyDown(e, chip.id, chip.label)}
              className={`dh-dnd-chip dh-simple-pill transition-colors ${chipSizeClass} ${
                isGrabbed ? "border-[#2fd37a] ring-2 ring-[#2fd37a]" : ""
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Action Buttons: Check, Reset, Undo last */}
      {!checked && (
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={state.answerIds.length === 0}
            onClick={handleCheck}
            className="dh-simple-btn dh-simple-btn-primary"
          >
            {examMode ? "Save answer" : "Check"}
          </button>
          <button
            type="button"
            disabled={state.history.length === 0}
            onClick={handleUndo}
            className="dh-simple-btn dh-simple-btn-surface"
          >
            <Undo2 className="size-4" aria-hidden="true" />
            <span>Undo last</span>
          </button>
          <button
            type="button"
            disabled={state.answerIds.length === 0}
            onClick={handleReset}
            className="dh-simple-btn dh-simple-btn-surface"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      )}

      {/* Post-Check Comparison: hidden in neutral examMode */}
      {!examMode && checked && lastResult && (
        <div className="dh-simple-card dh-fade-up space-y-2 p-4" data-testid="dnd-check-result">
          <p className="text-sm font-semibold">
            <span className="text-[#a8a2a3]">Your answer: </span>
            {lastResult.tokenResults.map((tok, i) => (
              <span key={`${tok.id}-${i}`}>
                <span className={tok.isWrong ? "font-extrabold text-[#ff5d5d]" : "text-[#f4f1f0]"}>
                  {tok.label}
                </span>
                {mode === "words" && i < lastResult.tokenResults.length - 1 ? " " : ""}
              </span>
            ))}
          </p>
          <p className="text-sm font-bold text-[#2fd37a]">Correct: {lastResult.correctText}</p>
        </div>
      )}
    </div>
  );
}
