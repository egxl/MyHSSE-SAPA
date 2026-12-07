import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { ReportCategorySchema, type ReportCategory, type WeatherTemplateKey } from "@sapa/shared";
import { CloudSun, MapPin } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useCurrentUser, useSimState, useWeatherInfoK3, type WeatherInfoK3Response } from "../lib/api";
import { AppleButton, GlassCard } from "../ui/primitives";

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  ppe_incomplete: "APD tidak lengkap",
  tool_lane_walk: "Berjalan di lajur alat",
  phone_headset: "HP/headset di zona alat",
  near_miss: "Near miss / kondisi tidak aman",
};

const WEATHER_LABELS: Record<WeatherTemplateKey, string> = {
  calm: "Cuaca tenang",
  moderate: "Cuaca sedang",
  strong_wind: "Angin kencang",
  heavy_rain: "Hujan lebat",
  low_visibility: "Jarak pandang rendah",
  general_fallback: "Templat standar HSSE",
};

const dateTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});
const number = new Intl.NumberFormat("id-ID");
const tabClass = "apple-pressable min-h-11 rounded-xl px-1.5 py-2 text-sm font-semibold text-[var(--text-secondary)] data-[state=active]:bg-[var(--tint-primary-soft)] data-[state=active]:text-[var(--tint-primary)] focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

export function reportCategoryLabel(category: string) {
  const parsed = ReportCategorySchema.safeParse(category);
  return parsed.success ? CATEGORY_LABELS[parsed.data] : category;
}

export function formatK3Time(iso: string) {
  return `${dateTime.format(new Date(iso))} WIB`;
}

function WeatherPanel({ snapshot, activeNote, isGeneralFallback }: WeatherInfoK3Response) {
  return (
    <div className="space-y-3">
      <GlassCard className="space-y-3">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <CloudSun aria-hidden="true" className="h-5 w-5 text-[var(--tint-primary)]" />
          Cuaca terminal
        </h2>
        {snapshot ? (
          <>
            <p className="apple-display text-2xl font-bold">{snapshot.condition}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm [&_dt]:text-[var(--text-secondary)] [&_dd]:font-semibold">
              <div><dt>Angin</dt><dd>{number.format(snapshot.windKnots)} kn · {snapshot.windDir}</dd></div>
              <div><dt>Hembusan</dt><dd>{number.format(snapshot.gustKnots)} kn</dd></div>
              <div><dt>Gelombang</dt><dd>{number.format(snapshot.waveMeters)} m</dd></div>
              <div><dt>Jarak pandang</dt><dd>{number.format(snapshot.visibilityKm)} km</dd></div>
            </dl>
            <p className="text-xs text-[var(--text-secondary)]">
              {snapshot.source === "bmkg" ? "BMKG" : "Data cadangan"} · <time dateTime={snapshot.fetchedAt}>{formatK3Time(snapshot.fetchedAt)}</time>
            </p>
          </>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">Data cuaca belum tersedia.</p>
        )}
      </GlassCard>
      <GlassCard className={`space-y-2 border ${isGeneralFallback ? "" : "border-[var(--k3-warn)]"}`}>
        <h2 className="text-base font-bold">
          {isGeneralFallback ? "Catatan umum K3" : `Catatan Cuaca K3 · ${activeNote ? WEATHER_LABELS[activeNote.templateKey] : ""}`}
        </h2>
        {isGeneralFallback && (
          <p className="text-sm text-[var(--text-secondary)]">Belum ada catatan cuaca baru hari ini.</p>
        )}
        <p className="text-sm">{activeNote?.meaningText ?? "Ikuti arahan pengawas lapangan dan hentikan pekerjaan jika ada bahaya yang mengancam jiwa."}</p>
        {activeNote && activeNote.precautions.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {activeNote.precautions.map((precaution, index) => <li key={index}>{precaution}</li>)}
          </ul>
        )}
        {activeNote?.publishedAt && (
          <p className="text-xs text-[var(--text-secondary)]">
            Diterbitkan HSSE · <time dateTime={activeNote.publishedAt}>{formatK3Time(activeNote.publishedAt)}</time>
          </p>
        )}
      </GlassCard>
    </div>
  );
}

function ViolationsPanel({ violations, zoneId }: {
  violations: WeatherInfoK3Response["violations7d"];
  zoneId: string;
}) {
  const [myZoneOnly, setMyZoneOnly] = useState(false);
  const visible = myZoneOnly ? violations.filter((report) => report.zoneId === zoneId) : violations;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Tervalidasi · 7 hari terakhir</h2>
        <div role="group" aria-label="Filter zona" className="flex gap-1">
          <AppleButton size="sm" variant={myZoneOnly ? "secondary" : "primary"} aria-pressed={!myZoneOnly} onClick={() => setMyZoneOnly(false)}>
            Semua
          </AppleButton>
          <AppleButton size="sm" variant={myZoneOnly ? "primary" : "secondary"} aria-pressed={myZoneOnly} onClick={() => setMyZoneOnly(true)}>
            Zona saya
          </AppleButton>
        </div>
      </div>
      {visible.length === 0 && (
        <GlassCard className="text-sm text-[var(--text-secondary)]">
          {myZoneOnly ? "Belum ada pelanggaran tervalidasi di zona Anda." : "Belum ada pelanggaran tervalidasi dalam 7 hari terakhir."}
        </GlassCard>
      )}
      {visible.length > 0 && (
        <ul className="space-y-2">
          {visible.map((report) => (
            <li key={report.id}>
              <GlassCard padding="sm" className="space-y-2">
                <h3 className="font-semibold">{reportCategoryLabel(report.category)}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {report.zoneName}{report.zoneId === zoneId && " · Zona Anda"}
                  {" · "}<time dateTime={report.incidentTime}>{formatK3Time(report.incidentTime)}</time>
                </p>
                <p className="rounded-xl bg-[var(--k3-safe-soft)] px-3 py-2 text-sm">
                  <strong className="text-[var(--k3-safe)]">Cara aman</strong>
                  <span className="block">{report.safeWayTip ?? "Panduan belum tersedia."}</span>
                </p>
              </GlassCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DangerZonesPanel({ zones, zoneId }: {
  zones: WeatherInfoK3Response["dangerZones"];
  zoneId: string;
}) {
  const score = (zone: (typeof zones)[number]) => zone.violations30d + zone.nearMisses30d + zone.incidents90d;
  const highestScore = Math.max(1, zones[0] ? score(zones[0]) : 0);

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        Pelanggaran dan near miss dalam 30 hari · kecelakaan kerja dalam 30 dan 90 hari
      </p>
      {zones.length === 0 && <GlassCard className="text-sm text-[var(--text-secondary)]">Belum ada data zona rawan.</GlassCard>}
      {zones.length > 0 && (
        <ol className="space-y-2">
          {zones.map((zone, index) => (
            <li key={zone.zoneId}>
              <GlassCard padding="sm" className="space-y-2">
                <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="tabular-nums text-[var(--tint-primary)]">#{index + 1}</span>
                  {zone.zoneName}
                  {zone.zoneId === zoneId && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--tint-primary)]">
                      <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> Zona Anda
                    </span>
                  )}
                </h2>
                <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-secondary)]">
                  <div className="h-full rounded-full bg-[var(--k3-warn)]" style={{ width: `${100 * score(zone) / highestScore}%` }} />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {zone.violations30d} pelanggaran · {zone.nearMisses30d} near miss · {zone.incidents30d} kecelakaan (30 hari) · {zone.incidents90d} kecelakaan (90 hari)
                </p>
              </GlassCard>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function InfoK3Page() {
  const { user, isPending } = useCurrentUser();
  const { zoneId } = useSimState();
  const info = useWeatherInfoK3(Boolean(user));
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab");
  const selectedTab = tab === "pelanggaran" || tab === "zona-rawan" ? tab : "cuaca";

  return (
    <div className="space-y-4">
      <h1 className="apple-display text-2xl font-bold">Info K3</h1>
      {isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat akun…</p>}
      {!isPending && !user && <Link className="text-sm font-semibold text-[var(--tint-primary)] underline" to="/login">Masuk untuk melihat Info K3</Link>}
      {user && info.isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat Info K3…</p>}
      {user && info.isError && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="alert">Info K3 gagal diperbarui.</p>
          <AppleButton size="sm" variant="secondary" loading={info.isFetching} onClick={() => void info.refetch()}>Coba lagi</AppleButton>
        </GlassCard>
      )}
      {user && info.data && (
        <Tabs.Root value={selectedTab} onValueChange={(value) => setParams(value === "cuaca" ? {} : { tab: value }, { replace: true })}>
          <Tabs.List aria-label="Info K3" className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-[var(--bg-surface-secondary)] p-1">
            <Tabs.Trigger className={tabClass} value="cuaca">Cuaca</Tabs.Trigger>
            <Tabs.Trigger className={tabClass} value="pelanggaran">Pelanggaran</Tabs.Trigger>
            <Tabs.Trigger className={tabClass} value="zona-rawan">Zona rawan</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="cuaca"><WeatherPanel {...info.data} /></Tabs.Content>
          <Tabs.Content value="pelanggaran"><ViolationsPanel violations={info.data.violations7d} zoneId={zoneId} /></Tabs.Content>
          <Tabs.Content value="zona-rawan"><DangerZonesPanel zones={info.data.dangerZones} zoneId={zoneId} /></Tabs.Content>
        </Tabs.Root>
      )}
    </div>
  );
}
