import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { EASE_OUT } from "../ui/primitives";

export interface HoldToConfirmButtonProps {
  children: ReactNode;
  /** What a screen reader hears, e.g. "Tahan untuk kirim Stop Work". */
  ariaLabel: string;
  onConfirm: () => void;
  holdMs?: number;
  disabled?: boolean;
  loading?: boolean;
}

/**
 * Danger action that fires only after being held (pointer, Enter or Space). A red fill wipes
 * across while held and snaps back on release, so a brush of the thumb cannot send it.
 */
export function HoldToConfirmButton({
  children,
  ariaLabel,
  onConfirm,
  holdMs = 1500,
  disabled = false,
  loading = false,
}: HoldToConfirmButtonProps) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const inactive = disabled || loading;

  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };

  const start = () => {
    if (inactive || timer.current !== null) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      navigator.vibrate?.(220);
      onConfirm();
    }, holdMs);
  };

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) start();
  };
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") cancel();
  };

  const label = loading ? "Mengirim…" : children;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-disabled={inactive}
      disabled={disabled}
      onPointerDown={(event) => {
        try {
          // Keep receiving pointerup even if the finger slides off the button.
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Some synthetic or stale pointers cannot be captured; the hold still works.
        }
        start();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={cancel}
      onContextMenu={(event) => event.preventDefault()}
      className="relative h-14 w-full select-none overflow-hidden rounded-xl type-headline cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: "var(--k3-danger-soft)",
        color: "var(--k3-danger)",
        boxShadow: "inset 0 0 0 1.5px var(--k3-danger)",
        touchAction: "none",
        WebkitTouchCallout: "none",
      }}
    >
      <span className="relative">{label}</span>
      <motion.span
        aria-hidden="true"
        className="absolute inset-0 grid place-items-center"
        style={{ backgroundColor: "var(--k3-danger)", color: "var(--text-on-tint)" }}
        initial={false}
        // Linear wipe while held (progress = time held); quick ease-out snap back on release.
        animate={{ clipPath: holding ? "inset(0% 0% 0% 0%)" : "inset(0% 100% 0% 0%)" }}
        transition={holding ? { duration: holdMs / 1000, ease: "linear" } : { duration: 0.2, ease: EASE_OUT }}
      >
        {label}
      </motion.span>
    </button>
  );
}
