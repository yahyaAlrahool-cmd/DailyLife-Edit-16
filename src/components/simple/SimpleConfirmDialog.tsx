import { useEffect, useId, useRef } from "react";

export interface ConfirmDialogAction {
  label: string;
  onClick: () => void;
  variant?: "primary" | "surface" | "danger";
}

export interface SimpleConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  actions: ConfirmDialogAction[];
  onClose: () => void;
  dir?: "ltr" | "rtl";
}

export function SimpleConfirmDialog({
  open,
  title,
  description,
  actions,
  onClose,
  dir = "ltr",
}: SimpleConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusFirst = () => {
      const root = dialogRef.current;
      if (!root) return;
      const focusable = root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length > 0) {
        focusable[0]?.focus({ preventScroll: true });
      } else {
        root.focus({ preventScroll: true });
      }
    };

    const rafId = requestAnimationFrame(focusFirst);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab") {
        const root = dialogRef.current;
        if (!root) return;
        const focusable = Array.from(
          root.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (event.shiftKey) {
          if (document.activeElement === first || !root.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !root.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (previousFocusRef.current && previousFocusRef.current.isConnected) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className="dh-simple-card w-full max-w-md space-y-4 p-6 outline-none"
      >
        <h2 id={titleId} className="text-lg font-bold text-[#f4f1f0]">
          {title}
        </h2>
        {description && (
          <p id={descId} className="text-sm leading-relaxed text-[#a8a2a3]">
            {description}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {actions.map((action, idx) => {
            const variantClass =
              action.variant === "primary"
                ? "dh-simple-btn-primary"
                : action.variant === "danger"
                  ? "border-[#ff5d5d]/50 bg-[#ff5d5d]/15 text-[#ff5d5d] hover:bg-[#ff5d5d]/25"
                  : "dh-simple-btn-surface";
            return (
              <button
                key={`${action.label}-${idx}`}
                type="button"
                onClick={action.onClick}
                className={`dh-simple-btn ${variantClass}`}
              >
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
