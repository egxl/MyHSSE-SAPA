import type { ReactNode } from "react";
import { Footprints } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Link } from "react-router-dom";
import { IS_DEMO_SIM_ENABLED } from "../lib/api";
import { APPLE_SPRING, AppleButton, GlassCard } from "../ui/primitives";

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

export function MotionLockOverlay({
  locked,
  onOpenSimulator,
  children,
}: {
  locked: boolean;
  onOpenSimulator: () => void;
  children?: ReactNode;
}) {
  return (
    <AnimatePresence>
      {locked && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="motion-lock-title"
          className="fixed inset-0 z-40 flex overflow-y-auto bg-[var(--bg-canvas)] p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={APPLE_SPRING}
        >
          <div className="m-auto w-full max-w-sm space-y-3">
            {children}
            <GlassCard padding="lg" className="space-y-4 text-center">
              <Footprints aria-hidden="true" className="mx-auto h-9 w-9 text-[var(--k3-warn)]" />
              <h1
                id="motion-lock-title"
                tabIndex={-1}
                ref={focusHeading}
                className="apple-display text-2xl font-bold focus:outline-none"
              >
                Anda sedang berjalan
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                SAPA bisa dibuka lagi setelah Anda berhenti di tempat aman. Ingat jam kejadian bila ingin melapor.
              </p>
              <p className="text-sm font-semibold text-[var(--k3-danger)]">
                Keadaan darurat: gunakan radio atau hubungi pos K3.
              </p>
              <Link
                to="/worker/stop-work"
                className="apple-pressable flex min-h-11 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-secondary)] px-4 text-sm font-semibold text-[var(--tint-primary)]"
              >
                Stop Work dari tempat aman
              </Link>
              {IS_DEMO_SIM_ENABLED && (
                <AppleButton variant="ghost" size="sm" onClick={onOpenSimulator}>
                  Buka Simulator
                </AppleButton>
              )}
            </GlassCard>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
