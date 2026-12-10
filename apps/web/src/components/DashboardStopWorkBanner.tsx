import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { StopWorkHazardType } from "@sapa/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MapPin,
  ShieldCheck,
  X,
} from "lucide-react";
import { ApiError, CURRENT_USER_QUERY_KEY, DASHBOARD_OVERVIEW_QUERY_KEY, apiFetch } from "../lib/api";
import { motion } from "motion/react";
import { AppleButton, CriticalBadge, EASE_DRAWER, GlassCard } from "../ui/primitives";

const STOP_WORK_POLL_MS = 2500;
const FEEDBACK_TIMEOUT_MS = 6000;
export const STOP_WORK_ACTIVE_QUERY_KEY = ["stop-work", "active"] as const;

export interface ActiveStopWorkEvent {
  id: string;
  clientId: string;
  reporterId: string;
  reporterName: string;
  reporterMyhsseId: string | null;
  zoneId: string;
  zoneCode: string | null;
  zoneName: string;
  hazardType: StopWorkHazardType;
  gpsDetected: boolean;
  status: "active" | "cleared";
  createdAt: string;
  clearedBy: string | null;
  clearedAt: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
}

export const fetchActiveStopWork = () => apiFetch<ActiveStopWorkResponse>("/api/stop-work/active");

export interface ActiveStopWorkResponse {
  events: ActiveStopWorkEvent[];
}

interface ClearStopWorkResponse {
  event: {
    id: string;
    status: "cleared";
    clearedBy: string | null;
    clearedAt: string | null;
  };
}

interface ValidateStopWorkResponse {
  event: {
    id: string;
    status: "validated" | "unvalidated";
    validatedBy: string | null;
    validatedAt: string | null;
  };
  pointsAwarded: number;
}

interface BannerFeedback {
  tone: "safe" | "warn" | "danger";
  text: string;
}

const HAZARD_LABELS: Record<StopWorkHazardType, string> = {
  blind_spot: "Orang berada di blind spot alat",
  unstable_load: "Muatan tidak stabil",
  severe_weather: "Cuaca ekstrem",
  other_life_threat: "Bahaya lain yang mengancam jiwa",
};

function formatEventTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export interface DashboardStopWorkBannerProps {
  isHsse: boolean;
}

/**
 * Live 2.5s polled top K3 Stop Work Authority banner with sequential
 * `Konfirmasi aman, lanjut kerja` -> `+25 Tervalidasi` / `0 Tidak tervalidasi` actions for HSSE.
 */
export function DashboardStopWorkBanner({ isHsse }: DashboardStopWorkBannerProps) {
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState(false);
  const [feedback, setFeedback] = useState<BannerFeedback | null>(null);

  // The KPI strip reads the overview query, so refresh it with the banner instead of waiting for its next poll.
  function refreshStopWorkViews() {
    void queryClient.invalidateQueries({ queryKey: ["stop-work"] });
    void queryClient.invalidateQueries({ queryKey: DASHBOARD_OVERVIEW_QUERY_KEY });
  }

  // Success messages are transient: drop them after a few seconds so they don't outlive the event
  // (or survive a demo reset). Warnings and errors stay until dismissed.
  useEffect(() => {
    if (feedback?.tone !== "safe") return;
    const timer = window.setTimeout(() => setFeedback(null), FEEDBACK_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const activeQuery = useQuery({
    queryKey: STOP_WORK_ACTIVE_QUERY_KEY,
    queryFn: fetchActiveStopWork,
    refetchInterval: STOP_WORK_POLL_MS,
  });

  const events = activeQuery.data?.events ?? [];
  const hasEvents = events.length > 0;
  const activeIdsKey = events
    .filter((e) => e.status === "active")
    .map((e) => e.id)
    .join(",");
  const seenActiveIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!hasEvents) {
      seenActiveIdsRef.current.clear();
      setHidden(false);
      return;
    }
    const activeIds = activeIdsKey ? activeIdsKey.split(",") : [];
    let hasNewActive = false;
    for (const id of activeIds) {
      if (!seenActiveIdsRef.current.has(id)) {
        hasNewActive = true;
        seenActiveIdsRef.current.add(id);
      }
    }
    if (hasNewActive) {
      setHidden(false);
    }
  }, [hasEvents, activeIdsKey]);

  const activeCount = events.filter((e) => e.status === "active").length;
  const clearedCount = events.filter((e) => e.status === "cleared").length;
  // Once every event is confirmed safe, work has resumed: drop the alarm styling and say what is left.
  const isAlarm = activeCount > 0;
  const bannerTone = isAlarm ? "var(--k3-danger)" : "var(--k3-warn)";
  const bannerSoft = isAlarm ? "var(--k3-danger-soft)" : "var(--k3-warn-soft)";
  const bannerTitle = isAlarm
    ? `Stop Work aktif (${activeCount})`
    : `Stop Work menunggu validasi (${clearedCount})`;

  const clearMutation = useMutation({
    mutationFn: (variables: { eventId: string; zoneName: string }) =>
      apiFetch<ClearStopWorkResponse>(`/api/stop-work/${variables.eventId}/clear`, {
        method: "POST",
      }),
    onSuccess: (_data, variables) => {
      setFeedback({
        tone: "safe",
        text: `Stop Work di ${variables.zoneName} dikonfirmasi aman. Lanjutkan validasi (+25 atau 0).`,
      });
      refreshStopWorkViews();
    },
    onError: (err, variables) => {
      if (err instanceof ApiError && (err.status === 409 || err.code === "INVALID_STATE")) {
        setFeedback({
          tone: "warn",
          text: `Status Stop Work di ${variables.zoneName} sudah berubah sebelumnya. Daftar diperbarui.`,
        });
        refreshStopWorkViews();
        return;
      }
      setFeedback({
        tone: "danger",
        text:
          err instanceof Error
            ? `Gagal mengonfirmasi aman: ${err.message}`
            : "Gagal mengonfirmasi kondisi aman Stop Work.",
      });
    },
  });

  const validateMutation = useMutation({
    mutationFn: (variables: { eventId: string; validated: boolean; zoneName: string }) =>
      apiFetch<ValidateStopWorkResponse>(`/api/stop-work/${variables.eventId}/validate`, {
        method: "POST",
        body: JSON.stringify({ validated: variables.validated }),
      }),
    onSuccess: (data, variables) => {
      setFeedback({
        tone: "safe",
        text: variables.validated
          ? `Stop Work di ${variables.zoneName} tervalidasi (+${data.pointsAwarded} poin pelapor).`
          : `Stop Work di ${variables.zoneName} dicatat tidak tervalidasi (0 poin, pelapor tidak disanksi).`,
      });
      refreshStopWorkViews();
      void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
    },
    onError: (err, variables) => {
      if (err instanceof ApiError && (err.status === 409 || err.code === "INVALID_STATE")) {
        setFeedback({
          tone: "warn",
          text: `Stop Work di ${variables.zoneName} sudah divalidasi sebelumnya. Daftar diperbarui.`,
        });
        refreshStopWorkViews();
        return;
      }
      setFeedback({
        tone: "danger",
        text:
          err instanceof Error
            ? `Gagal memvalidasi Stop Work: ${err.message}`
            : "Gagal memvalidasi Stop Work.",
      });
    },
  });

  const pendingClearId = clearMutation.isPending ? clearMutation.variables?.eventId : null;
  const pendingValidate = validateMutation.isPending ? validateMutation.variables : null;

  if (!activeQuery.isError && events.length === 0 && !feedback) {
    return null;
  }

  return (
    <motion.section
      aria-label="Status Stop Work aktif"
      className="space-y-3"
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: EASE_DRAWER }}
    >
      {activeQuery.isError ? (
        <GlassCard padding="md">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 type-subhead"
            style={{ color: "var(--k3-danger)" }}
          >
            <span>
              Gagal memuat status Stop Work:{" "}
              {activeQuery.error instanceof Error
                ? activeQuery.error.message
                : "Terjadi kesalahan"}
            </span>
            <AppleButton
              variant="secondary"
              size="sm"
              onClick={() => void activeQuery.refetch()}
            >
              Coba Lagi
            </AppleButton>
          </div>
        </GlassCard>
      ) : null}

      {events.length > 0 ? (
        hidden ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
            style={{ backgroundColor: bannerSoft }}
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
                style={{ color: bannerTone }}
              />
              <span className="type-subhead font-bold" style={{ color: bannerTone }}>
                {bannerTitle}
              </span>
              <span className="type-footnote font-medium apple-tabular" style={{ color: "var(--text-secondary)" }}>
                {activeCount} aktif · {clearedCount} menunggu validasi
              </span>
            </div>
            <AppleButton
              variant="secondary"
              size="sm"
              aria-expanded={false}
              onClick={() => setHidden(false)}
            >
              <ChevronDown className="h-4 w-4" />
              <span>Tampilkan Stop Work</span>
            </AppleButton>
          </div>
        ) : (
          <div
            role="region"
            aria-label="Banner Stop Work aktif"
            className="relative rounded-xl p-4 sm:p-5 space-y-4"
            style={{ backgroundColor: bannerSoft }}
          >
            {isAlarm && (
              // Two pulses when a Stop Work arrives, then still: people read this screen.
              <motion.span
                key={activeCount}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl"
                style={{ boxShadow: "0 0 0 2px var(--k3-danger)" }}
                initial={{ opacity: 0, scale: 1 }}
                animate={{ opacity: [0, 1, 0, 1, 0], scale: [1, 1.01, 1.02, 1.01, 1.02] }}
                transition={{ duration: 1.6, ease: "easeOut" }}
              />
            )}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  {isAlarm && <CriticalBadge>Siaga K3</CriticalBadge>}
                  <span className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                    Pembaruan otomatis 2,5 dtk
                  </span>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <AlertTriangle
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0"
                    strokeWidth={2.4}
                    style={{ color: bannerTone }}
                  />
                  <h2
                    className="type-title-2"
                    style={{ color: bannerTone }}
                  >
                    {bannerTitle}
                  </h2>
                </div>
                <p className="type-subhead apple-tabular" style={{ color: "var(--text-primary)" }}>
                  {activeCount} aktif menghentikan pekerjaan · {clearedCount} menunggu validasi
                  HSSE (+25 tervalidasi / 0 tidak tervalidasi).
                </p>
              </div>

              <AppleButton
                variant="secondary"
                size="sm"
                aria-expanded={true}
                onClick={() => setHidden(true)}
              >
                <ChevronUp className="h-4 w-4" />
                <span>Sembunyikan Stop Work</span>
              </AppleButton>
            </div>

            <div className="grid gap-3">
              {events.map((event) => {
                const isClearingThis = pendingClearId === event.id;
                const isValidatingThis = pendingValidate?.eventId === event.id;
                const isActive = event.status === "active";

                return (
                  <div
                    key={event.id}
                    className="rounded-xl p-4 space-y-3"
                    style={{ backgroundColor: "var(--bg-surface)" }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className="type-footnote font-bold"
                            style={{ color: isActive ? "var(--k3-danger)" : "var(--k3-warn)" }}
                          >
                            {isActive
                              ? "Aktif · Operasi Dihentikan"
                              : "Aman · Menunggu Validasi"}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 type-footnote font-semibold"
                            style={{ color: "var(--text-primary)" }}
                          >
                            <MapPin
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                              style={{ color: "var(--tint-primary)" }}
                            />
                            <span>
                              {event.zoneName}
                              {event.zoneCode ? ` (${event.zoneCode})` : ""}
                            </span>
                          </span>
                        </div>
                        <h3 className="type-headline">
                          {HAZARD_LABELS[event.hazardType]}
                        </h3>
                        <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                          Pelapor: <strong>{event.reporterName}</strong>
                          {event.reporterMyhsseId ? ` (${event.reporterMyhsseId})` : ""} ·{" "}
                          {event.gpsDetected ? "GPS terdeteksi" : "Zona manual"} · Pukul{" "}
                          <span className="apple-tabular">{formatEventTime(event.createdAt)}</span>
                          {event.clearedAt
                            ? ` · Dikonfirmasi aman pukul ${formatEventTime(event.clearedAt)}`
                            : ""}
                        </p>
                      </div>

                      {isHsse ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {isActive ? (
                            <AppleButton
                              variant="primary"
                              size="sm"
                              loading={isClearingThis}
                              disabled={isClearingThis || isValidatingThis}
                              onClick={() =>
                                clearMutation.mutate({
                                  eventId: event.id,
                                  zoneName: event.zoneName,
                                })
                              }
                            >
                              <ShieldCheck className="h-4 w-4" />
                              <span>Konfirmasi aman, lanjut kerja</span>
                            </AppleButton>
                          ) : (
                            <>
                              <AppleButton
                                variant="primary"
                                size="sm"
                                loading={isValidatingThis && pendingValidate?.validated === true}
                                disabled={isClearingThis || isValidatingThis}
                                onClick={() =>
                                  validateMutation.mutate({
                                    eventId: event.id,
                                    validated: true,
                                    zoneName: event.zoneName,
                                  })
                                }
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                <span>+25 Tervalidasi</span>
                              </AppleButton>
                              <AppleButton
                                variant="secondary"
                                size="sm"
                                loading={isValidatingThis && pendingValidate?.validated === false}
                                disabled={isClearingThis || isValidatingThis}
                                onClick={() =>
                                  validateMutation.mutate({
                                    eventId: event.id,
                                    validated: false,
                                    zoneName: event.zoneName,
                                  })
                                }
                              >
                                <span>0 Tidak tervalidasi</span>
                              </AppleButton>
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="type-footnote font-semibold" style={{ color: "var(--text-secondary)" }}>
                          Menunggu tindakan Tim HSSE
                        </span>
                      )}
                    </div>

                    {isHsse && !isActive ? (
                      <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                        Pilihan <strong>0 Tidak tervalidasi</strong> tidak memberi sanksi apa pun
                        kepada pelapor.
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : null}

      {feedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 type-subhead font-medium"
          style={{
            backgroundColor:
              feedback.tone === "warn"
                ? "var(--k3-warn-soft)"
                : feedback.tone === "danger"
                  ? "var(--k3-danger-soft)"
                  : "var(--bg-surface)",
            color:
              feedback.tone === "safe"
                ? "var(--k3-safe)"
                : feedback.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-danger)",
          }}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === "safe" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup notifikasi Stop Work"
            className="apple-pressable rounded-lg p-1 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </motion.section>
  );
}
