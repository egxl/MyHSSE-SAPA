import { DEFAULT_CALIBRATION } from "@sapa/shared";
import { AlertTriangle, CheckCircle2, CloudSun, FileWarning, MapPin } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { MiniMap } from "../components/terminalMap/LazyMiniMap";
import { useCurrentUser, useMyPoints, useSimState, useWeatherInfoK3, useZones, type PointsMeResponse } from "../lib/api";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  AnimatedNumber,
  AppleButton,
  EASE_OUT,
  EmptyState,
  GlassCard,
  SectionHeader,
  TierLabel,
  TierRing,
} from "../ui/primitives";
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
const detailLink = "type-subhead font-semibold text-[var(--tint-primary)]";

interface PointsGain {
  key: number;
  from: number;
  fromProgress: number;
  delta: number;
  tierUp: boolean;
}

interface SeenPoints {
  points: number;
  tier: string;
  progress: number;
}

/**
 * Compares the points on screen with the last points this user saw (kept in sessionStorage), so a
 * gain from induction, a validated report or a Stop Work plays once when they come back to Beranda.
 * The first visit after activation counts up from before the induction award.
 */
function usePointsGain(userId: string | undefined, data: PointsMeResponse | undefined, justAwarded: number | null) {
  const [gain, setGain] = useState<PointsGain | null>(null);
  const points = data?.points90d;
  const tier = data?.tier;

  useEffect(() => {
    if (!userId || !data) return;
    const storageKey = `sapa:seen-points:${userId}`;
    let seen: SeenPoints | null = null;
    try {
      seen = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as SeenPoints | null;
    } catch {
      seen = null;
    }
    const progress = tierProgress(data);
    sessionStorage.setItem(storageKey, JSON.stringify({ points: data.points90d, tier: data.tier, progress }));

    if (!seen && justAwarded) {
      seen = { points: data.points90d - justAwarded, tier: data.tier, progress: 0 };
    }
    if (seen && data.points90d > seen.points) {
      const tierUp = seen.tier !== data.tier;
      setGain({
        key: Date.now(),
        from: seen.points,
        fromProgress: tierUp ? 0 : seen.progress,
        delta: data.points90d - seen.points,
        tierUp,
      });
    }
    // Only re-check when the numbers change, not on every refetch of the same values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, points, tier]);

  return gain;
}

/** Share of the way from the current tier's floor to the next tier (1 at the top tier). */
function tierProgress(points: Pick<PointsMeResponse, "tier" | "nextTier" | "points90d" | "pointsToNextTier">): number {
  if (!points.nextTier) return 1;
  const tiers = DEFAULT_CALIBRATION.tiers;
  const floor = points.tier === "Bronze" ? 0 : tiers[points.tier.toLowerCase() as keyof typeof tiers];
  const span = points.points90d - floor + points.pointsToNextTier;
  return span > 0 ? (points.points90d - floor) / span : 0;
}

function TodayMissions({ missions, inductionPoints }: {
  missions: PointsMeResponse["todayMissions"];
  inductionPoints: number;
}) {
  return (
    <div>
      <SectionHeader>Misi hari ini</SectionHeader>
      <GlassCard inset>
        <div className="flex items-baseline justify-between gap-3 px-4 py-3 type-subhead">
          <span>
            Induksi harian{" "}
            <strong className="apple-tabular text-[var(--tint-primary)]">+{inductionPoints}</strong>
          </span>
          <span className={missions.inductionDone ? "font-semibold text-[var(--k3-safe)]" : "text-[var(--text-secondary)]"}>
            {missions.inductionDone ? "Selesai" : "Belum selesai"}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-3 px-4 py-3 type-subhead">
          <span>
            Misi Fokus{" "}
            <strong className="apple-tabular text-[var(--tint-primary)]">+{DEFAULT_CALIBRATION.focusMission}</strong>
          </span>
          <span className={missions.focusMissionStatus === "passed" ? "font-semibold text-[var(--k3-safe)]" : "text-[var(--text-secondary)]"}>
            {FOCUS_STATUS[missions.focusMissionStatus]}
          </span>
        </div>
        <div className="px-4 py-3 space-y-2">
          <h3 className="type-footnote font-semibold" style={{ color: "var(--text-secondary)" }}>
            Laporan hari ini
          </h3>
          {missions.recentReports.length === 0 ? (
            <EmptyState
              icon={FileWarning}
              className="py-3"
              title="Belum ada laporan hari ini"
              description="Lihat bahaya atau pelanggaran? Satu laporan valid bernilai poin."
              action={<Link to="/worker/lapor" className={detailLink}>Tegur / lapor</Link>}
            />
          ) : (
            <ul className="space-y-2">
              {missions.recentReports.map((report) => (
                <li key={report.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 type-subhead">
                  <span>{reportCategoryLabel(report.category)}</span>
                  <span className="type-footnote apple-tabular text-[var(--text-secondary)]">
                    {REPORT_STATUS[report.status]} · <time dateTime={report.incidentTime}>{formatK3Time(report.incidentTime)}</time>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </GlassCard>
    </div>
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
  const arrival = state as { justActivated?: boolean; pointsAwarded?: number } | null;
  const justAwarded = user?.accessStatus === "active" && arrival?.justActivated
    ? arrival.pointsAwarded ?? DEFAULT_CALIBRATION.induction
    : null;
  const gain = usePointsGain(user?.id, data, justAwarded);

  if (isPending) {
    return <GlassCard role="status" className="type-subhead text-[var(--text-secondary)]">Memuat Beranda…</GlassCard>;
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h1 className="type-large-title">Beranda Pekerja</h1>
        <p className="type-subhead text-[var(--text-secondary)]">Masuk dengan ID MyHSSE untuk memulai verifikasi akses.</p>
        <AppleButton onClick={() => navigate("/login")}>Masuk</AppleButton>
      </GlassCard>
    );
  }

  const isActive = user.accessStatus === "active";
  const activation = state as { justActivated?: boolean; pointsAwarded?: number; expiresAt?: string | null } | null;
  const justActivated = isActive && activation?.justActivated;
  const inductionPoints = justActivated ? activation.pointsAwarded ?? DEFAULT_CALIBRATION.induction : DEFAULT_CALIBRATION.induction;

  return (
    <div className="space-y-5">
      <h1 className="type-large-title">Beranda</h1>

      <GlassCard padding="lg" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="type-title-2 break-words">{user.name}</h2>
            <p className="type-subhead text-[var(--text-secondary)]">{user.workerType}</p>
          </div>
          {data && (
            <div className="relative">
              <TierRing
                key={gain?.key ?? "steady"}
                tier={data.tier}
                progress={tierProgress(data)}
                fromProgress={gain?.fromProgress}
                label={`${number.format(data.points90d)} poin, tier ${data.tier}${data.nextTier ? `, ${number.format(data.pointsToNextTier)} poin lagi menuju ${data.nextTier}` : ""}`}
              >
                <p className="type-title-2 apple-tabular leading-none">
                  <AnimatedNumber value={data.points90d} from={gain?.from} format={(value) => number.format(value)} />
                </p>
                <p className="type-caption text-[var(--text-secondary)]">poin</p>
                <motion.span
                  className="mt-0.5 inline-block"
                  initial={gain?.tierUp ? { scale: 0.6 } : false}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", duration: 0.5, bounce: 0.25, delay: 0.45 }}
                >
                  <TierLabel tier={data.tier} />
                </motion.span>
              </TierRing>
              {gain && (
                <motion.span
                  key={gain.key}
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2 right-0 rounded-full px-2 py-0.5 type-footnote font-bold apple-tabular"
                  style={{ backgroundColor: "var(--k3-safe)", color: "var(--text-on-tint)" }}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: [0, 1, 1, 0], y: -12 }}
                  transition={{ duration: 0.9, ease: EASE_OUT, opacity: { duration: 0.9, times: [0, 0.15, 0.7, 1] } }}
                >
                  +{number.format(gain.delta)}
                </motion.span>
              )}
              {gain && (
                <span role="status" className="sr-only">
                  +{number.format(gain.delta)} poin{gain.tierUp ? `. Naik ke tier ${data.tier}!` : ""}
                </span>
              )}
            </div>
          )}
        </div>
        {points.isPending && <p role="status" className="type-subhead text-[var(--text-secondary)]">Memuat poin…</p>}
        {points.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Poin gagal diperbarui.</p>}
        {data && (
          <p className="type-subhead text-[var(--text-secondary)]">
            {data.nextTier ? `${number.format(data.pointsToNextTier)} poin lagi menuju ${data.nextTier}` : "Anda sudah mencapai tier tertinggi."}
          </p>
        )}
        {isActive ? (
          <p className="flex items-center gap-1.5 type-subhead font-semibold text-[var(--k3-safe)]">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>
              {justActivated && activation.expiresAt
                ? <>Akses aktif hingga <time dateTime={activation.expiresAt}>{formatK3Time(activation.expiresAt)}</time></>
                : "Akses aktif (maks. 24 jam)"}
            </span>
          </p>
        ) : (
          <AppleButton size="sm" onClick={() => navigate(user.accessStatus === "unverified" ? "/f1" : "/f2a")}>
            {user.accessStatus === "unverified" ? "Mulai Registrasi F1" : "Mulai Cek APD (F2a)"}
          </AppleButton>
        )}
      </GlassCard>

      <div className="grid grid-cols-2 gap-2.5">
        <AppleButton disabled={!isActive} onClick={() => navigate("/worker/lapor")}>
          <FileWarning aria-hidden="true" className="h-4 w-4 shrink-0" /> Tegur / lapor
        </AppleButton>
        <AppleButton variant="danger" onClick={() => navigate("/worker/stop-work")}>
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" /> Stop Work
        </AppleButton>
      </div>

      <div>
        <SectionHeader>Cuaca terminal</SectionHeader>
        <GlassCard inset>
          <div className="flex items-center justify-between gap-3 px-4 py-3 type-subhead">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <CloudSun aria-hidden="true" className="h-4 w-4 text-[var(--tint-primary)]" />
              Kondisi
            </span>
            <span className="apple-tabular text-right font-medium">
              {snapshot
                ? `${number.format(snapshot.windKnots)} kn · gust ${number.format(snapshot.gustKnots)} kn · ${snapshot.condition}`
                : "Belum tersedia"}
            </span>
          </div>
          {weather.data?.activeNote && (
            <div className="px-4 py-3">
              <p className="line-clamp-2 type-subhead text-[var(--text-secondary)]">{weather.data.activeNote.meaningText}</p>
            </div>
          )}
          <div className="px-4 py-3">
            <Link to="/worker/info" className={detailLink}>Lihat catatan K3</Link>
          </div>
        </GlassCard>
      </div>

      <div>
        <SectionHeader>Zona Anda hari ini</SectionHeader>
        <GlassCard inset>
          <div className="flex items-center justify-between gap-3 px-4 py-3 type-subhead">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <MapPin aria-hidden="true" className="h-4 w-4 text-[var(--tint-primary)]" />
              Lokasi
            </span>
            <span className="font-semibold text-right">
              {currentZone?.name ?? zoneAlert?.zoneName ?? "Zona belum terdeteksi"}
            </span>
          </div>
          {zoneAlert && (
            <div className="bg-[var(--k3-warn-soft)] px-4 py-3 type-subhead">
              <Link to="/worker/info?tab=zona-rawan" className="font-semibold text-[var(--k3-warn)]">
                Zona rawan #{dangerIndex + 1}
              </Link>
              <p className="mt-1 type-footnote apple-tabular text-[var(--text-secondary)]">
                {zoneAlert.violations30d} pelanggaran · {zoneAlert.nearMisses30d} near miss (30 hari) · {zoneAlert.incidents90d} kecelakaan (90 hari)
              </p>
            </div>
          )}
        </GlassCard>
        <div className="mt-3">
          <MiniMap />
        </div>
      </div>

      {data && <TodayMissions missions={data.todayMissions} inductionPoints={inductionPoints} />}
    </div>
  );
}
