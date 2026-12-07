import { useState, type FormEvent } from "react";
import { CloudSun } from "lucide-react";
import { DEFAULT_CALIBRATION, WeatherTemplateKeySchema } from "@sapa/shared";
import { DASHBOARD_POLL_MS, usePublishWeatherNote, useWeatherInfoK3, type DashboardOverviewResponse } from "../lib/api";
import { formatK3Time } from "../pages/InfoK3Page";
import { AppleButton, GlassCard } from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID");
const templateLabels = {
  calm: "Tenang",
  moderate: "Angin sedang",
  strong_wind: "Angin kencang",
  heavy_rain: "Hujan lebat",
  low_visibility: "Jarak pandang rendah",
  general_fallback: "Templat standar HSSE",
};
const fieldClass = "w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

export function DashboardKpiStrip({ kpis }: { kpis?: DashboardOverviewResponse["kpis"] }) {
  const cards = [
    { label: "Pekerja di area", value: kpis?.workersInArea },
    { label: "Lolos cek APD", value: kpis?.ppePassPct, percent: true, count: kpis?.ppePassCount },
    { label: "Induksi hari ini", value: kpis?.inductionPct, percent: true, count: kpis?.inductionPassedCount },
    { label: "Laporan menunggu", value: kpis?.pendingReports, tone: "warn" },
    { label: "Stop Work aktif", value: kpis?.activeStopWork, tone: "danger" },
    { label: "Banding terbuka", value: kpis?.openAppeals, tone: "warn" },
    { label: "Akses diblokir", value: kpis?.blockedUsers, tone: "danger" },
  ];

  return (
    <section aria-label="Ringkasan operasional K3">
      <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {cards.map(({ label, value, percent, count, tone }) => (
          <GlassCard key={label} padding="sm" className="min-w-0 space-y-1">
            <dt className="text-xs font-semibold text-[var(--text-secondary)]">{label}</dt>
            <dd
              className="apple-display apple-tabular text-2xl font-bold"
              style={{ color: value && tone ? `var(--k3-${tone})` : undefined }}
            >
              {value === undefined ? "—" : `${number.format(value)}${percent ? "%" : ""}`}
            </dd>
            {count !== undefined && <dd className="text-xs text-[var(--text-secondary)]">{number.format(count)} lulus</dd>}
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
      <h3 className="font-semibold">Draf catatan cuaca K3</h3>
      <fieldset disabled={publish.isPending} className="min-w-0 space-y-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>Templat</span>
          <select name="templateKey" required defaultValue={suggestedTemplate === "general_fallback" ? "" : suggestedTemplate} className={fieldClass}>
            <option value="" disabled>Pilih templat</option>
            {WeatherTemplateKeySchema.options.filter((key) => key !== "general_fallback").map((key) => (
              <option key={key} value={key}>{templateLabels[key]}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Artinya:</span>
          <textarea name="meaningText" rows={3} required className={fieldClass} />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Tindakan kewaspadaan</span>
          <textarea name="precautions" rows={3} required placeholder="Satu tindakan per baris" className={fieldClass} />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4 accent-[var(--tint-primary)]" checked={includeQuiz} onChange={(event) => setIncludeQuiz(event.currentTarget.checked)} />
          Tambah 1 soal kuis cuaca
        </label>
        {includeQuiz && (
          <fieldset className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-3">
            <legend className="px-1 text-sm font-semibold">Soal kuis cuaca</legend>
            <label className="block space-y-1 text-sm">Pertanyaan<input name="question" required className={fieldClass} /></label>
            {["A", "B", "C"].map((letter) => (
              <label key={letter} className="block space-y-1 text-sm">Jawaban {letter}<input name="answer" required className={fieldClass} /></label>
            ))}
            <label className="block space-y-1 text-sm">
              Jawaban benar
              <select name="correctIndex" className={fieldClass}>
                <option value="0">A</option><option value="1">B</option><option value="2">C</option>
              </select>
            </label>
            <label className="block space-y-1 text-sm">Penjelasan (opsional)<textarea name="explanation" rows={2} className={fieldClass} /></label>
          </fieldset>
        )}
        <AppleButton type="submit" size="sm" loading={publish.isPending}>Terbitkan ke aplikasi &amp; induksi</AppleButton>
      </fieldset>
      {(validationError || publish.isError) && (
        <p role="alert" className="text-sm text-[var(--k3-danger)]">{validationError || "Catatan cuaca gagal diterbitkan. Coba lagi."}</p>
      )}
      {publish.isSuccess && <p role="status" className="text-sm text-[var(--k3-safe)]">Catatan cuaca diterbitkan.</p>}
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
        <h2 id="dashboard-weather-title" className="apple-display flex items-center gap-2 text-xl font-bold">
          <CloudSun aria-hidden="true" className="size-5 shrink-0 text-[var(--tint-primary)]" />
          Cuaca &amp; catatan cuaca K3
        </h2>
        {weather.isError && <p role="alert" className="text-sm text-[var(--k3-danger)]">Data cuaca gagal diperbarui.</p>}
        <div className={isHsse ? "grid gap-5 md:grid-cols-2" : "space-y-4"}>
          <div className="min-w-0 space-y-3">
            {snapshot ? (
              <>
                <h3 className="apple-display text-lg font-semibold">{snapshot.condition}</h3>
                <dl className="grid grid-cols-2 gap-2 text-sm [&_dd]:font-semibold [&_dt]:text-[var(--text-secondary)]">
                  <div><dt>Angin</dt><dd>{number.format(snapshot.windKnots)} knot · {snapshot.windDir}</dd></div>
                  <div><dt>Hembusan</dt><dd className={snapshot.gustKnots >= gustKnotsAlert ? "text-[var(--k3-warn)]" : undefined}>{number.format(snapshot.gustKnots)} knot</dd></div>
                  <div><dt>Gelombang</dt><dd>{number.format(snapshot.waveMeters)} m</dd></div>
                  <div><dt>Jarak pandang</dt><dd>{number.format(snapshot.visibilityKm)} km</dd></div>
                </dl>
                <p className="text-xs text-[var(--text-secondary)]">
                  {snapshot.source === "bmkg" ? "Prakiraan BMKG" : "Data cadangan"} · <time dateTime={snapshot.fetchedAt}>{formatK3Time(snapshot.fetchedAt)}</time>
                </p>
              </>
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">{weather.isPending ? "Memuat prakiraan cuaca…" : "Prakiraan cuaca belum tersedia."}</p>
            )}
            {suggestedTemplate && suggestedTemplate !== "general_fallback" && (
              <p className="text-sm text-[var(--text-secondary)]">Templat disarankan <strong>{templateLabels[suggestedTemplate]}</strong></p>
            )}
            {activeNote && (
              <div className="space-y-2 rounded-xl bg-[var(--bg-surface-secondary)] p-3 text-sm [overflow-wrap:anywhere]">
                <h3 className="font-semibold">Catatan aktif · {templateLabels[activeNote.templateKey]}</h3>
                <p className="whitespace-pre-wrap">{activeNote.meaningText}</p>
                <ul className="list-disc space-y-1 pl-5">
                  {activeNote.precautions.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
                {activeNote.publishedAt && <time className="text-xs text-[var(--text-secondary)]" dateTime={activeNote.publishedAt}>{formatK3Time(activeNote.publishedAt)}</time>}
              </div>
            )}
          </div>
          {isHsse && !weather.isPending && <WeatherNoteEditor suggestedTemplate={suggestedTemplate ?? "general_fallback"} />}
        </div>
      </GlassCard>
    </section>
  );
}
