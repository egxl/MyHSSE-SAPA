import { useEffect, useRef, useState, type FormEvent } from "react";
import { motion } from "motion/react";
import { CloudSun } from "lucide-react";
import { DEFAULT_CALIBRATION, WeatherTemplateKeySchema } from "@sapa/shared";
import { DASHBOARD_POLL_MS, usePublishWeatherNote, useWeatherInfoK3, type DashboardOverviewResponse } from "../lib/api";
import { formatK3Time } from "../pages/InfoK3Page";
import { AnimatedNumber, AppleButton, EASE_OUT, FIELD_CLASS, GlassCard, Sparkline } from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID");
const templateLabels = {
  calm: "Tenang",
  moderate: "Angin sedang",
  strong_wind: "Angin kencang",
  heavy_rain: "Hujan lebat",
  low_visibility: "Jarak pandang rendah",
  general_fallback: "Templat standar HSSE",
};
const textareaClass =
  "w-full rounded-[10px] bg-[var(--fill)] px-3 py-2 type-subhead text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

interface KpiCard {
  label: string;
  value?: number;
  percent?: boolean;
  count?: number;
  tone?: "warn" | "danger";
  /** Last 7 days, oldest first. */
  trend?: number[];
  trendLabel?: string;
}

/** "naik 4 poin dari kemarin" style summary for screen readers. */
function describeTrend(trend: number[], percent: boolean | undefined, label: string): string {
  const today = trend[trend.length - 1];
  const yesterday = trend[trend.length - 2];
  const unit = percent ? " poin persen" : "";
  const delta = today - yesterday;
  const change = delta === 0 ? "sama dengan kemarin" : `${delta > 0 ? "naik" : "turun"} ${number.format(Math.abs(delta))}${unit} dari kemarin`;
  return `${label} 7 hari: ${trend.map((value) => number.format(value)).join(", ")}; ${change}.`;
}

/**
 * Brief background tint when a polled KPI changes (not on first load, not when unchanged), so the
 * presenter's audience sees which tile just moved.
 */
function ChangeFlash({ value, tone }: { value?: number; tone?: "warn" | "danger" }) {
  const previous = useRef(value);
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    if (previous.current !== undefined && value !== undefined && value !== previous.current) {
      setFlashKey((key) => key + 1);
    }
    previous.current = value;
  }, [value]);

  if (flashKey === 0) return null;
  return (
    <motion.span
      key={flashKey}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{ backgroundColor: `color-mix(in srgb, var(--k3-${tone ?? "safe"}) 12%, transparent)` }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={{ duration: 0.8, delay: 0.2, ease: EASE_OUT }}
    />
  );
}

export function DashboardKpiStrip({ kpis, trends }: {
  kpis?: DashboardOverviewResponse["kpis"];
  trends?: DashboardOverviewResponse["trends7d"];
}) {
  const cards: KpiCard[] = [
    { label: "Pekerja di area", value: kpis?.workersInArea },
    { label: "Lolos cek APD", value: kpis?.ppePassPct, percent: true, count: kpis?.ppePassCount, trend: trends?.ppePassPct },
    { label: "Induksi hari ini", value: kpis?.inductionPct, percent: true, count: kpis?.inductionPassedCount, trend: trends?.inductionPct },
    { label: "Laporan menunggu", value: kpis?.pendingReports, tone: "warn", trend: trends?.reports, trendLabel: "Laporan masuk" },
    { label: "Stop Work aktif", value: kpis?.activeStopWork, tone: "danger", trend: trends?.stopWork, trendLabel: "Stop Work" },
    { label: "Banding terbuka", value: kpis?.openAppeals, tone: "warn" },
    { label: "Akses diblokir", value: kpis?.blockedUsers, tone: "danger" },
  ];

  return (
    <section aria-label="Ringkasan operasional K3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {cards.map(({ label, value, percent, count, tone, trend, trendLabel }) => (
          <GlassCard key={label} padding="sm" className="relative flex min-w-0 flex-col gap-1 overflow-hidden">
            <ChangeFlash value={value} tone={tone} />
            <dt className="relative type-footnote text-[var(--text-secondary)]">{label}</dt>
            <dd
              className="relative type-title-1 apple-tabular"
              style={{ color: value && tone ? `var(--k3-${tone})` : undefined }}
            >
              {value === undefined ? "—" : (
                <AnimatedNumber value={value} duration={0.4} format={(shown) => `${number.format(shown)}${percent ? "%" : ""}`} />
              )}
            </dd>
            {count !== undefined && (
              <dd className="relative type-caption apple-tabular text-[var(--text-secondary)]">
                {number.format(count)} lulus
              </dd>
            )}
            {trend && trend.some((point) => point > 0) && (
              <dd className="relative mt-auto pt-1">
                <span className="sr-only">{describeTrend(trend, percent, trendLabel ?? label)}</span>
                <Sparkline
                  values={trend}
                  max={percent ? 100 : undefined}
                  color={tone ? `var(--k3-${tone})` : "var(--tint-primary)"}
                />
                {trendLabel && (
                  <span aria-hidden="true" className="type-caption text-[var(--text-tertiary)]">{trendLabel} · 7 hari</span>
                )}
              </dd>
            )}
          </GlassCard>
        ))}
      </dl>
    </section>
  );
}

function WeatherNoteEditor({ suggestedTemplate }: { suggestedTemplate: keyof typeof templateLabels }) {
  const [includeQuiz, setIncludeQuiz] = useState(false);
  const [validationError, setValidationError] = useState("");
  const publish = usePublishWeatherNote();

  function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (publish.isPending) return;

    const form = new FormData(event.currentTarget);
    const template = WeatherTemplateKeySchema.safeParse(form.get("templateKey"));
    const meaningText = String(form.get("meaningText") ?? "").trim();
    const precautions = String(form.get("precautions") ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!template.success || !meaningText || precautions.length === 0) {
      setValidationError("Pilih templat, isi artinya, dan tambahkan minimal satu tindakan kewaspadaan.");
      return;
    }

    const question = String(form.get("question") ?? "").trim();
    const options = form.getAll("answer").map((answer) => String(answer).trim());
    if (includeQuiz && (!question || options.some((option) => !option))) {
      setValidationError("Isi pertanyaan dan semua pilihan jawaban kuis.");
      return;
    }
    const explanation = String(form.get("explanation") ?? "").trim();
    setValidationError("");
    publish.mutate({
      templateKey: template.data,
      meaningText,
      precautions,
      quizQuestion: includeQuiz ? {
        id: crypto.randomUUID(),
        question,
        options,
        correctIndex: Number(form.get("correctIndex")),
        explanation: explanation || undefined,
      } : null,
    });
  }

  return (
    <form className="min-w-0 space-y-3" onSubmit={submitNote} onChange={() => {
      if (validationError) setValidationError("");
      if (publish.isSuccess || publish.isError) publish.reset();
    }}>
      <h3 className="type-headline">Draf catatan cuaca K3</h3>
      <fieldset disabled={publish.isPending} className="min-w-0 space-y-3">
        <label className="block space-y-1 type-subhead font-medium">
          <span>Templat</span>
          <select name="templateKey" required defaultValue={suggestedTemplate === "general_fallback" ? "" : suggestedTemplate} className={FIELD_CLASS}>
            <option value="" disabled>Pilih templat</option>
            {WeatherTemplateKeySchema.options.filter((key) => key !== "general_fallback").map((key) => (
              <option key={key} value={key}>{templateLabels[key]}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 type-subhead font-medium">
          <span>Artinya:</span>
          <textarea name="meaningText" rows={3} required className={textareaClass} />
        </label>
        <label className="block space-y-1 type-subhead font-medium">
          <span>Tindakan kewaspadaan</span>
          <textarea name="precautions" rows={3} required placeholder="Satu tindakan per baris" className={textareaClass} />
        </label>
        <label className="flex items-center gap-2 type-subhead font-medium">
          <input type="checkbox" className="size-4 accent-[var(--tint-primary)]" checked={includeQuiz} onChange={(event) => setIncludeQuiz(event.currentTarget.checked)} />
          Tambah 1 soal kuis cuaca
        </label>
        {includeQuiz && (
          <fieldset className="space-y-2 rounded-xl bg-[var(--fill)] p-3">
            <legend className="px-1 type-subhead font-semibold">Soal kuis cuaca</legend>
            <label className="block space-y-1 type-subhead">Pertanyaan<input name="question" required className={FIELD_CLASS} /></label>
            {["A", "B", "C"].map((letter) => (
              <label key={letter} className="block space-y-1 type-subhead">Jawaban {letter}<input name="answer" required className={FIELD_CLASS} /></label>
            ))}
            <label className="block space-y-1 type-subhead">
              Jawaban benar
              <select name="correctIndex" className={FIELD_CLASS}>
                <option value="0">A</option><option value="1">B</option><option value="2">C</option>
              </select>
            </label>
            <label className="block space-y-1 type-subhead">Penjelasan (opsional)<textarea name="explanation" rows={2} className={textareaClass} /></label>
          </fieldset>
        )}
        <AppleButton type="submit" size="sm" loading={publish.isPending}>Terbitkan ke aplikasi &amp; induksi</AppleButton>
      </fieldset>
      {(validationError || publish.isError) && (
        <p role="alert" className="type-subhead text-[var(--k3-danger)]">{validationError || "Catatan cuaca gagal diterbitkan. Coba lagi."}</p>
      )}
      {publish.isSuccess && <p role="status" className="type-subhead text-[var(--k3-safe)]">Catatan cuaca diterbitkan.</p>}
    </form>
  );
}

export function DashboardWeatherPanel({ isHsse, gustKnotsAlert = DEFAULT_CALIBRATION.gustKnotsAlert }: {
  isHsse: boolean;
  gustKnotsAlert?: number;
}) {
  const weather = useWeatherInfoK3(true, DASHBOARD_POLL_MS);
  const { snapshot, activeNote, suggestedTemplate } = weather.data ?? {};

  return (
    <section aria-labelledby="dashboard-weather-title">
      <GlassCard padding="lg" className="space-y-4">
        <h2 id="dashboard-weather-title" className="type-title-3 flex items-center gap-2">
          <CloudSun aria-hidden="true" className="size-5 shrink-0 text-[var(--tint-primary)]" />
          Cuaca &amp; catatan cuaca K3
        </h2>
        {weather.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Data cuaca gagal diperbarui.</p>}
        <div className={isHsse ? "grid gap-6 md:grid-cols-2" : "space-y-4"}>
          <div className="min-w-0 space-y-3">
            {snapshot ? (
              <>
                <h3 className="type-headline">{snapshot.condition}</h3>
                <dl className="grid grid-cols-2 gap-2.5 type-subhead">
                  <div className="rounded-[10px] bg-[var(--fill)] px-3 py-2">
                    <dt className="type-caption text-[var(--text-secondary)]">Angin</dt>
                    <dd className="mt-0.5 font-semibold apple-tabular">{number.format(snapshot.windKnots)} knot · {snapshot.windDir}</dd>
                  </div>
                  <div className="rounded-[10px] bg-[var(--fill)] px-3 py-2">
                    <dt className="type-caption text-[var(--text-secondary)]">Hembusan</dt>
                    <dd className={`mt-0.5 font-semibold apple-tabular ${snapshot.gustKnots >= gustKnotsAlert ? "text-[var(--k3-warn)]" : ""}`}>{number.format(snapshot.gustKnots)} knot</dd>
                  </div>
                  <div className="rounded-[10px] bg-[var(--fill)] px-3 py-2">
                    <dt className="type-caption text-[var(--text-secondary)]">Gelombang</dt>
                    <dd className="mt-0.5 font-semibold apple-tabular">{number.format(snapshot.waveMeters)} m</dd>
                  </div>
                  <div className="rounded-[10px] bg-[var(--fill)] px-3 py-2">
                    <dt className="type-caption text-[var(--text-secondary)]">Jarak pandang</dt>
                    <dd className="mt-0.5 font-semibold apple-tabular">{number.format(snapshot.visibilityKm)} km</dd>
                  </div>
                </dl>
                <p className="type-footnote text-[var(--text-secondary)]">
                  {snapshot.source === "bmkg" ? "Prakiraan BMKG" : "Data cadangan"} · <time dateTime={snapshot.fetchedAt}>{formatK3Time(snapshot.fetchedAt)}</time>
                </p>
              </>
            ) : (
              <p className="type-subhead text-[var(--text-secondary)]">{weather.isPending ? "Memuat prakiraan cuaca…" : "Prakiraan cuaca belum tersedia."}</p>
            )}
            {suggestedTemplate && suggestedTemplate !== "general_fallback" && (
              <p className="type-subhead text-[var(--text-secondary)]">Templat disarankan <strong>{templateLabels[suggestedTemplate]}</strong></p>
            )}
            {activeNote && (
              <div className="space-y-2 rounded-xl bg-[var(--fill)] p-3.5 type-subhead [overflow-wrap:anywhere]">
                <h3 className="font-semibold">Catatan aktif · {templateLabels[activeNote.templateKey]}</h3>
                <p className="whitespace-pre-wrap">{activeNote.meaningText}</p>
                <ul className="list-disc space-y-1 pl-5">
                  {activeNote.precautions.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
                {activeNote.publishedAt && <time className="type-footnote text-[var(--text-secondary)]" dateTime={activeNote.publishedAt}>{formatK3Time(activeNote.publishedAt)}</time>}
              </div>
            )}
          </div>
          {isHsse && !weather.isPending && <WeatherNoteEditor suggestedTemplate={suggestedTemplate ?? "general_fallback"} />}
        </div>
      </GlassCard>
    </section>
  );
}
