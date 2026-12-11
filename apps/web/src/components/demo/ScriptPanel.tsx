import { ChevronLeft, ChevronRight, ListChecks, LoaderCircle } from "lucide-react";
import { chapterNames, DEMO_STEPS, type DemoStep, type ScriptEvent, type ScriptState } from "../../demo/script";
import { AppleButton } from "../../ui/primitives";

export interface ScriptPanelProps {
  state: ScriptState;
  steps?: DemoStep[];
  running: boolean;
  error: string | null;
  dispatch: (event: ScriptEvent) => void;
}

/** Collapsible presenter drawer: step title, talking points, chapter list and Prev/Next. */
export function ScriptPanel({ state, steps = DEMO_STEPS, running, error, dispatch }: ScriptPanelProps) {
  const step = steps[state.index]!;
  const chapters = chapterNames(steps);
  const started = state.runId > 0;

  return (
    <aside
      aria-label="Naskah presenter"
      className="apple-material absolute inset-y-0 right-0 z-20 flex w-[min(22rem,90vw)] flex-col gap-3 overflow-y-auto p-4"
      style={{ boxShadow: "-12px 0 40px rgba(0,0,0,.25)", color: "var(--text-primary)" }}
    >
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4" style={{ color: "var(--tint-primary)" }} aria-hidden="true" />
        <h2 className="type-headline">Naskah demo</h2>
        {running ? (
          <LoaderCircle role="status" aria-label="Menjalankan langkah" className="ml-auto h-4 w-4 animate-spin" />
        ) : (
          <span className="ml-auto type-caption text-[var(--text-secondary)]">
            {started ? `Langkah ${state.index + 1} / ${steps.length}` : "Belum mulai"}
          </span>
        )}
      </div>

      <div>
        <p className="type-caption text-[var(--text-secondary)]">{step.chapter}</p>
        <h3 className="type-title3 mt-0.5">{step.title}</h3>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 type-subhead text-[var(--text-secondary)]">
          {step.talkingPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        {step.scenario ? (
          <p className="mt-2 type-caption text-[var(--text-tertiary)]">Skenario: {step.scenario}</p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="type-footnote text-[var(--k3-danger)]">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <AppleButton size="sm" variant="secondary" onClick={() => dispatch({ type: "prev" })} disabled={state.index === 0}>
          <ChevronLeft className="h-4 w-4" />
          <span>Sebelumnya</span>
        </AppleButton>
        <AppleButton size="sm" className="flex-1" onClick={() => dispatch({ type: "next" })}>
          <span>{started ? "Berikutnya" : "Mulai"}</span>
          <ChevronRight className="h-4 w-4" />
        </AppleButton>
      </div>

      <nav aria-label="Bab" className="space-y-2">
        {chapters.map((chapter, chapterIndex) => (
          <div key={chapter}>
            <button
              type="button"
              onClick={() => dispatch({ type: "chapter", chapter: chapterIndex + 1 })}
              className="apple-pressable type-footnote font-semibold cursor-pointer text-[var(--tint-primary)]"
            >
              {chapterIndex + 1}. {chapter}
            </button>
            <ol className="mt-1 space-y-0.5">
              {steps.map((candidate, index) =>
                candidate.chapter === chapter ? (
                  <li key={candidate.id}>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: "goto", index })}
                      aria-current={started && index === state.index ? "step" : undefined}
                      className={[
                        "w-full rounded-md px-2 py-1 text-left type-footnote cursor-pointer",
                        started && index === state.index
                          ? "bg-[var(--fill)] font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)]",
                      ].join(" ")}
                    >
                      {index + 1}. {candidate.title}
                    </button>
                  </li>
                ) : null,
              )}
            </ol>
          </div>
        ))}
      </nav>

      <p className="mt-auto type-caption text-[var(--text-tertiary)]">
        → / Spasi berikutnya · ← sebelumnya · 1–{Math.min(9, chapters.length)} bab · R reset skenario · P autoplay · Esc tutup
      </p>
    </aside>
  );
}
