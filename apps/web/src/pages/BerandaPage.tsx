import { DEFAULT_CALIBRATION } from "@sapa/shared";
import { AlertTriangle, CloudSun, FileWarning, MapPin } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCurrentUser, useMyPoints, useSimState, useWeatherInfoK3, useZones, type PointsMeResponse } from "../lib/api";
import { AppleButton, GlassCard, TierBadge } from "../ui/primitives";
import { formatK3Time, reportCategoryLabel } from "./InfoK3Page";

const number = new Intl.NumberFormat("id-ID");
const REPORT_STATUS = {
  pending: "Menunggu validasi HSSE",
  valid: "Divalidasi HSSE",
  invalid: "Tidak valid",
  fake: "Dinyatakan palsu",
};
const FOCUS_STATUS = {
  passed: "Selesai",
  failed: "Tidak tercapai",
  pending: "Belum selesai",
};
const detailLink = "font-semibold text-[var(--tint-primary)] underline underline-offset-4";

function TodayMissions({ missions, inductionPoints }: {
  missions: PointsMeResponse["todayMissions"];
  inductionPoints: number;
}) {
  return (
    <GlassCard className="space-y-3">
      <h2 className="text-base font-bold">Misi hari ini</h2>
      <dl className="space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt>Induksi harian <strong className="text-[var(--tint-primary)]">+{inductionPoints}</strong></dt>
          <dd className={missions.inductionDone ? "text-[var(--k3-safe)]" : "text-[var(--text-secondary)]"}>
            {missions.inductionDone ? "Selesai" : "Belum selesai"}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Misi Fokus <strong className="text-[var(--tint-primary)]">+{DEFAULT_CALIBRATION.focusMission}</strong></dt>
          <dd className={missions.focusMissionStatus === "passed" ? "text-[var(--k3-safe)]" : "text-[var(--text-secondary)]"}>
            {FOCUS_STATUS[missions.focusMissionStatus]}
          </dd>
        </div>
      </dl>
      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-sm">
        <h3 className="font-semibold">Laporan hari ini</h3>
        {missions.recentReports.length === 0 ? (
          <p className="text-[var(--text-secondary)]">Belum ada laporan hari ini.</p>
        ) : (
          <ul className="space-y-2">
            {missions.recentReports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span>{reportCategoryLabel(report.category)}</span>
                <span className="text-xs text-[var(--text-secondary)]">
                  {REPORT_STATUS[report.status]} · <time dateTime={report.incidentTime}>{formatK3Time(report.incidentTime)}</time>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GlassCard>
  );
}

export function BerandaPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { user, isPending } = useCurrentUser();
  const { zoneId } = useSimState();
  const points = useMyPoints(user?.id);
  const weather = useWeatherInfoK3(Boolean(user));
  const zones = useZones(Boolean(user));
  const currentZone = zones.data?.find((zone) => zone.id === zoneId);
  const dangerIndex = weather.data?.dangerZones.findIndex((zone) => zone.zoneId === zoneId) ?? -1;
  const zoneAlert = weather.data?.dangerZones[dangerIndex];
  const snapshot = weather.data?.snapshot;
  const data = points.data;

  if (isPending) {
    return <GlassCard role="status">Memuat Beranda…</GlassCard>;
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h1 className="apple-display text-2xl font-bold">Beranda Pekerja</h1>
        <p className="text-sm text-[var(--text-secondary)]">Masuk dengan ID MyHSSE untuk memulai verifikasi akses.</p>
        <AppleButton onClick={() => navigate("/login")}>Masuk</AppleButton>
      </GlassCard>
    );
  }

  const isActive = user.accessStatus === "active";
  const activation = state as { justActivated?: boolean; pointsAwarded?: number; expiresAt?: string | null } | null;
  const justActivated = isActive && activation?.justActivated;
  const inductionPoints = justActivated ? activation.pointsAwarded ?? DEFAULT_CALIBRATION.induction : DEFAULT_CALIBRATION.induction;

  return (
    <div className="space-y-4">
      <h1 className="apple-display text-2xl font-bold">Beranda</h1>
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="apple-display break-words text-xl font-bold">{user.name}</h2>
            <p className="text-sm text-[var(--text-secondary)]">{user.workerType}</p>
          </div>
          {data && (
            <div className="text-right">
              <TierBadge tier={data.tier} className="uppercase" />
              <p className="apple-display mt-1 text-2xl font-bold tabular-nums">{number.format(data.points90d)} <span className="text-sm">poin</span></p>
            </div>
          )}
        </div>
        {points.isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat poin…</p>}
        {points.isError && <p role="alert" className="text-sm text-[var(--k3-danger)]">Poin gagal diperbarui.</p>}
        {data && <p className="text-sm text-[var(--text-secondary)]">
          {data.nextTier ? `${number.format(data.pointsToNextTier)} poin lagi menuju ${data.nextTier}` : "Anda sudah mencapai tier tertinggi."}
        </p>}
        {isActive ? (
          <p className="rounded-xl bg-[var(--k3-safe-soft)] px-3 py-2 text-sm font-semibold text-[var(--k3-safe)]">
            {justActivated && activation.expiresAt
              ? <>Akses aktif hingga <time dateTime={activation.expiresAt}>{formatK3Time(activation.expiresAt)}</time></>
              : "Akses aktif (maks. 24 jam)"}
          </p>
        ) : (
          <AppleButton size="sm" onClick={() => navigate(user.accessStatus === "unverified" ? "/f1" : "/f2a")}>
            {user.accessStatus === "unverified" ? "Mulai Registrasi F1" : "Mulai Cek APD (F2a)"}
          </AppleButton>
        )}
      </GlassCard>

      <div className="grid grid-cols-2 gap-2">
        <AppleButton disabled={!isActive} onClick={() => navigate("/worker/lapor")}>
          <FileWarning aria-hidden="true" className="h-4 w-4 shrink-0" /> Tegur / lapor
        </AppleButton>
        <AppleButton variant="danger" onClick={() => navigate("/worker/stop-work")}>
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" /> Stop Work
        </AppleButton>
      </div>

      <GlassCard className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <CloudSun aria-hidden="true" className="h-5 w-5 text-[var(--tint-primary)]" /> Cuaca terminal
        </h2>
        <p className="text-sm">
          {snapshot
            ? `Angin ${number.format(snapshot.windKnots)} kn · hembusan ${number.format(snapshot.gustKnots)} kn · ${snapshot.condition}`
            : "Data cuaca belum tersedia."}
        </p>
        {weather.data?.activeNote && <p className="line-clamp-2 text-sm text-[var(--text-secondary)]">{weather.data.activeNote.meaningText}</p>}
        <Link to="/worker/info" className={`text-sm ${detailLink}`}>Catatan K3</Link>
      </GlassCard>

      <GlassCard className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <MapPin aria-hidden="true" className="h-5 w-5 text-[var(--tint-primary)]" /> Zona Anda hari ini
        </h2>
        <p className="font-semibold">{currentZone?.name ?? zoneAlert?.zoneName ?? "Zona belum terdeteksi"}</p>
        {zoneAlert && (
          <div className="rounded-xl bg-[var(--k3-warn-soft)] px-3 py-2 text-sm">
            <Link to="/worker/info?tab=zona-rawan" className={detailLink}>Zona rawan #{dangerIndex + 1}</Link>
            <p className="mt-1">{zoneAlert.violations30d} pelanggaran · {zoneAlert.nearMisses30d} near miss (30 hari) · {zoneAlert.incidents90d} kecelakaan (90 hari)</p>
          </div>
        )}
      </GlassCard>

      {data && <TodayMissions missions={data.todayMissions} inductionPoints={inductionPoints} />}
    </div>
  );
}
