import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { EASE_OUT, GlassCard } from "../ui/primitives";

export interface VerdictCardProps {
  tone: "safe" | "warn" | "danger";
  title: string;
  detail?: string;
  /** Called once after `holdMs`, e.g. to route to the next step. */
  onDone?: () => void;
  holdMs?: number;
}

const ICON_PATHS = {
  // Check mark.
  safe: "M7 12.5l3.2 3.2L17 9",
  // Exclamation: stem then dot.
  warn: "M12 7v6M12 16.5v.01",
  danger: "M8.5 8.5l7 7M15.5 8.5l-7 7",
};

/**
 * Result card for a check (PPE, quiz): scales in, draws its icon, holds about 1.2 s so the person
 * sees the outcome, then hands off. Announced to screen readers as a status.
 */
export function VerdictCard({ tone, title, detail, onDone, holdMs = 1200 }: VerdictCardProps) {
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!done.current) return;
    const timer = window.setTimeout(() => done.current?.(), holdMs);
    return () => window.clearTimeout(timer);
  }, [holdMs]);

  const color = `var(--k3-${tone})`;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
    >
      <GlassCard padding="lg" role="status" className="flex flex-col items-center gap-3 py-10 text-center">
        <span
          aria-hidden="true"
          className="grid h-20 w-20 place-items-center rounded-full"
          style={{ backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }}
        >
          <svg viewBox="0 0 24 24" className="h-11 w-11" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
            <motion.path
              d={ICON_PATHS[tone]}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.32, delay: 0.12, ease: EASE_OUT }}
            />
          </svg>
        </span>
        <p className="type-title-2">{title}</p>
        {detail && <p className="max-w-xs type-subhead text-[var(--text-secondary)]">{detail}</p>}
      </GlassCard>
    </motion.div>
  );
}
