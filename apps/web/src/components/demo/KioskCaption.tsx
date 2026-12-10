import type { DemoStep } from "../../demo/script";

/** Bottom caption for unattended autoplay: there is no presenter voice, so the talking points are on screen. */
export function KioskCaption({ step, index, total }: { step: DemoStep; index: number; total: number }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="apple-material pointer-events-none absolute inset-x-4 bottom-4 z-10 rounded-2xl px-5 py-3"
      style={{ boxShadow: "0 8px 30px rgba(0,0,0,.3)", color: "var(--text-primary)" }}
    >
      <div className="flex items-baseline gap-3">
        <span className="type-caption text-[var(--text-secondary)]">
          {index + 1}/{total} · {step.chapter}
        </span>
        <strong className="type-headline">{step.title}</strong>
      </div>
      <p className="mt-1 type-subhead text-[var(--text-secondary)]">{step.talkingPoints.join("  ·  ")}</p>
    </div>
  );
}
