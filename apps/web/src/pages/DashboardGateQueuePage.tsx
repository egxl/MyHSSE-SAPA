import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { DEFAULT_CALIBRATION } from "@sapa/shared";
import { DashboardAppealsPanel, DashboardCsmsLeaderboard, DashboardInductionEditor } from "../components/DashboardCsmsAppealsPanels";
import { DashboardDangerZonePanel, DashboardHeatmapPanel } from "../components/DashboardHeatmapZonePanels";
import { DashboardKpiStrip, DashboardWeatherPanel } from "../components/DashboardKpiWeatherPanels";
import { DashboardReportQueuePanel } from "../components/DashboardReportQueuePanel";
import { DashboardStopWorkBanner } from "../components/DashboardStopWorkBanner";
import { ApiError, DASHBOARD_OVERVIEW_QUERY_KEY, DASHBOARD_POLL_MS, IS_DEMO_SIM_ENABLED, apiFetch, useCurrentUser, useDashboardCalibration, useDashboardOverview } from "../lib/api";
import { AppleButton, GlassCard } from "../ui/primitives";

const SLA_TARGET_SEC = 5 * 60;
const GATE_QUEUE_QUERY_KEY = ["induction", "gate-queue"] as const;

export interface GateQueueItem {
  id: string;
  userId: string;
  workerName: string;
  myhsseId: string;
  workerType: string;
  companyName: string | null;
  faceScore: number;
  helmetScore: number;
  vestScore: number;
  bootsScore: number;
  aiOutcome: string;
  hasPhotos: boolean;
  createdAt: string;
}

interface GateQueueResponse {
  items: GateQueueItem[];
}

interface GateQueuePhotosResponse {
  id: string;
  selfiePhotoRef: string;
  bootsPhotoRef: string;
}

interface GateDecideResponse {
  id: string;
  decision: "approved" | "retake";
  gateReviewerId: string;
  reviewedAt: string;
}

interface FeedbackBanner {
  tone: "safe" | "warn" | "danger";
  text: string;
}

function formatElapsedSla(createdAt: string, nowMs: number): {
  elapsedSec: number;
  formatted: string;
  overdue: boolean;
  tone: "safe" | "warn" | "danger";
} {
  const createdMs = Date.parse(createdAt);
  const elapsedSec = Number.isNaN(createdMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  const overdue = elapsedSec > SLA_TARGET_SEC;
  const tone: "safe" | "warn" | "danger" = overdue
    ? "danger"
    : elapsedSec >= 180
      ? "warn"
      : "safe";

  return { elapsedSec, formatted, overdue, tone };
}

function getScoreTone(score: number): {
  fgVar: string;
  bgVar: string;
  label: string;
} {
  if (score >= DEFAULT_CALIBRATION.ppeThresholds.pass) {
    return {
      fgVar: "var(--k3-safe)",
      bgVar: "var(--k3-safe-soft)",
      label: "Lolos",
    };
  }
  if (score >= DEFAULT_CALIBRATION.ppeThresholds.review) {
    return {
      fgVar: "var(--k3-warn)",
      bgVar: "var(--k3-warn-soft)",
      label: "Ragu",
    };
  }
  return {
    fgVar: "var(--k3-danger)",
    bgVar: "var(--k3-danger-soft)",
    label: "Rendah",
  };
}

function formatSubmittedTime(iso: string): string {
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

function ScoreBadge({ label, score }: { label: string; score: number }) {
  const tone = getScoreTone(score);
  return (
    <div
      className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5"
      style={{
        backgroundColor: tone.bgVar,
        border: "1px solid var(--border-subtle)",
      }}
    >
      <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
        {label}
      </span>
      <span
        className="apple-tabular text-xs font-bold"
        style={{ color: tone.fgVar }}
      >
        {Math.round(score * 100)}%
      </span>
    </div>
  );
}

/**
 * Dashboard K3 for Gate Officers, HSSE, and Safety Committee.
 */
export function DashboardGateQueuePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isLoading: userLoading } = useCurrentUser();

  const [selectedItem, setSelectedItem] = useState<GateQueueItem | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<FeedbackBanner | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canReviewQueue = user?.role === "gate" || user?.role === "hsse";
  const canAccessDashboard = canReviewQueue || user?.role === "safety_committee";
  const overview = useDashboardOverview(canAccessDashboard ? user?.id : undefined);
  const calibration = useDashboardCalibration(canAccessDashboard).data?.calibration;

  const queueQuery = useQuery({
    queryKey: GATE_QUEUE_QUERY_KEY,
    queryFn: () => apiFetch<GateQueueResponse>("/api/induction/gate-queue"),
    enabled: canReviewQueue,
    refetchInterval: DASHBOARD_POLL_MS,
  });

  const items = queueQuery.data?.items ?? [];

  useEffect(() => {
    if (!canReviewQueue || items.length === 0) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [canReviewQueue, items.length]);

  const photosQuery = useQuery({
    queryKey: ["induction", "gate-queue", selectedItem?.id ?? null, "photos"],
    queryFn: () =>
      apiFetch<GateQueuePhotosResponse>(
        `/api/induction/gate-queue/${selectedItem!.id}/photos`,
      ),
    enabled: Boolean(canReviewQueue && selectedItem?.id),
    staleTime: 60_000,
  });

  const decideMutation = useMutation({
    mutationFn: (variables: {
      checkId: string;
      decision: "approved" | "retake";
      workerName: string;
    }) =>
      apiFetch<GateDecideResponse>(
        `/api/induction/gate-queue/${variables.checkId}/decide`,
        {
          method: "POST",
          body: JSON.stringify({ decision: variables.decision }),
        },
      ),
    onSuccess: (_data, variables) => {
      setFeedbackBanner({
        tone: variables.decision === "approved" ? "safe" : "warn",
        text:
          variables.decision === "approved"
            ? `APD lengkap untuk ${variables.workerName} — akses F2b diaktifkan.`
            : `Permintaan foto ulang APD dikirim ke ${variables.workerName}.`,
      });
      setSelectedItem((current) =>
        current?.id === variables.checkId ? null : current,
      );
      void queryClient.invalidateQueries({ queryKey: GATE_QUEUE_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_OVERVIEW_QUERY_KEY });
    },
    onError: (err, variables) => {
      if (
        err instanceof ApiError &&
        (err.status === 409 || err.code === "ALREADY_DECIDED")
      ) {
        setFeedbackBanner({
          tone: "warn",
          text: `Cek APD milik ${variables.workerName} sudah diputuskan sebelumnya. Antrean diperbarui.`,
        });
        setSelectedItem((current) =>
          current?.id === variables.checkId ? null : current,
        );
        void queryClient.invalidateQueries({ queryKey: GATE_QUEUE_QUERY_KEY });
        return;
      }

      setFeedbackBanner({
        tone: "danger",
        text:
          err instanceof Error
            ? `Gagal menyimpan keputusan: ${err.message}`
            : "Gagal menyimpan keputusan Gate.",
      });
    },
  });

  if (userLoading) {
    return (
      <GlassCard padding="lg">
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Memuat sesi dashboard operasional...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5" style={{ color: "var(--k3-warn)" }} />
          <h2 className="apple-display text-lg font-bold">Masuk Diperlukan</h2>
        </div>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Silakan masuk sebagai Petugas Gate, Tim HSSE, atau Safety Committee untuk membuka Dashboard K3.
          {IS_DEMO_SIM_ENABLED
            ? " Anda juga dapat memilih peran Gate atau HSSE pada header di atas."
            : ""}
        </p>
        <AppleButton size="sm" onClick={() => navigate("/login")}>
          Ke Halaman Masuk
        </AppleButton>
      </GlassCard>
    );
  }

  if (!canAccessDashboard) {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5" style={{ color: "var(--k3-danger)" }} />
          <h2 className="apple-display text-lg font-bold">
            Akses khusus Dashboard K3
          </h2>
        </div>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Akun aktif saat ini adalah <strong>{user.name}</strong> ({user.role}). Dashboard K3
          hanya dapat diakses oleh Petugas Gate, Tim HSSE, dan Safety Committee.
          {IS_DEMO_SIM_ENABLED
            ? " Gunakan tombol Gate atau HSSE di bilah atas untuk beralih."
            : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          {user.role === "worker" ? (
            <AppleButton size="sm" onClick={() => navigate("/worker")}>
              Ke Beranda Pekerja
            </AppleButton>
          ) : null}
          <AppleButton variant="secondary" size="sm" onClick={() => navigate("/login")}>
            Ganti Akun
          </AppleButton>
        </div>
      </GlassCard>
    );
  }

  const activePendingCheckId = decideMutation.isPending
    ? decideMutation.variables?.checkId
    : null;
  const isHsse = user.role === "hsse";

  return (
    <div className="space-y-6">
      <DashboardStopWorkBanner isHsse={isHsse} />

      {overview.isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat ringkasan Dashboard K3…</p>}
      {overview.isError && <p role="alert" className="text-sm text-[var(--k3-danger)]">Ringkasan Dashboard K3 gagal diperbarui.</p>}
      <DashboardKpiStrip kpis={overview.data?.kpis} />
      <DashboardWeatherPanel key={user.id} isHsse={isHsse} gustKnotsAlert={calibration?.gustKnotsAlert} />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <DashboardDangerZonePanel zones={overview.data?.dangerZones} chronology={overview.data?.incidentChronologies90d} />
        <DashboardHeatmapPanel zones={overview.data?.heatmapZones} />
      </div>

      {canReviewQueue && (
      <section aria-label="Cek APD perlu ditinjau" className="space-y-5">
      <GlassCard padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--tint-primary-soft)",
                  color: "var(--tint-primary)",
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full animate-pulse"
                  style={{ backgroundColor: "var(--tint-primary)" }}
                />
                <span>Pembaruan otomatis 2,5 dtk</span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor:
                    items.length > 0 ? "var(--k3-warn-soft)" : "var(--k3-safe-soft)",
                  color: items.length > 0 ? "var(--k3-warn)" : "var(--k3-safe)",
                }}
              >
                <Clock className="h-3 w-3" />
                <span>Target SLA &le; 5 menit</span>
              </span>
            </div>
            <h2 className="apple-display text-2xl font-bold">Cek APD perlu ditinjau</h2>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              Antrean hasil AI kamera berkeyakinan sedang (<code>ragu</code>) yang menunggu
              verifikasi Petugas Gate sebelum pekerja melanjutkan ke F2b.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="rounded-2xl px-4 py-2 text-right"
              style={{
                backgroundColor: "var(--bg-surface-secondary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <p
                className="text-[0.6875rem] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-tertiary)" }}
              >
                Menunggu Tinjauan
              </p>
              <p className="apple-display apple-tabular text-2xl font-bold">
                {items.length}
              </p>
            </div>
            <AppleButton
              variant="secondary"
              size="sm"
              loading={queueQuery.isFetching}
              onClick={() => void queueQuery.refetch()}
              aria-label="Muat ulang antrean cek APD"
            >
              <RefreshCw className="h-4 w-4" />
              <span className="hidden sm:inline">Muat Ulang</span>
            </AppleButton>
          </div>
        </div>
      </GlassCard>

      {feedbackBanner ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor:
              feedbackBanner.tone === "safe"
                ? "var(--k3-safe-soft)"
                : feedbackBanner.tone === "warn"
                  ? "var(--k3-warn-soft)"
                  : "var(--k3-danger-soft)",
            color:
              feedbackBanner.tone === "safe"
                ? "var(--k3-safe)"
                : feedbackBanner.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-danger)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.tone === "safe" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Tutup notifikasi"
            className="apple-pressable rounded-lg p-1 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {queueQuery.isError ? (
        <GlassCard padding="md">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 text-sm"
            style={{ color: "var(--k3-danger)" }}
          >
            <span>
              Gagal memuat antrean Gate:{" "}
              {queueQuery.error instanceof Error
                ? queueQuery.error.message
                : "Terjadi kesalahan"}
            </span>
            <AppleButton
              variant="secondary"
              size="sm"
              onClick={() => void queueQuery.refetch()}
            >
              Coba Lagi
            </AppleButton>
          </div>
        </GlassCard>
      ) : null}

      {queueQuery.isLoading ? (
        <GlassCard padding="lg">
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            Memuat antrean cek APD...
          </p>
        </GlassCard>
      ) : items.length === 0 ? (
        <GlassCard padding="lg" className="text-center space-y-2 py-10">
          <div
            className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "var(--k3-safe-soft)",
              color: "var(--k3-safe)",
            }}
          >
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h3 className="apple-display text-lg font-bold">
            Tidak ada antrean cek APD saat ini
          </h3>
          <p
            className="mx-auto max-w-md text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Semua pemeriksaan APD telah tertangani. Pengajuan baru dengan status AI{" "}
            <code>ragu</code> akan muncul otomatis di sini dalam 2,5 detik.
          </p>
        </GlassCard>
      ) : (
        <div className="grid gap-4">
          {items.map((item) => {
            const sla = formatElapsedSla(item.createdAt, nowMs);
            const slaFg =
              sla.tone === "danger"
                ? "var(--k3-danger)"
                : sla.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-safe)";
            const slaBg =
              sla.tone === "danger"
                ? "var(--k3-danger-soft)"
                : sla.tone === "warn"
                  ? "var(--k3-warn-soft)"
                  : "var(--k3-safe-soft)";
            const isDecidingThis = activePendingCheckId === item.id;

            return (
              <GlassCard key={item.id} padding="md" className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="apple-display text-lg font-bold">
                        {item.workerName}
                      </h3>
                      <span
                        className="rounded-lg px-2 py-0.5 text-xs font-semibold"
                        style={{
                          backgroundColor: "var(--tint-primary-soft)",
                          color: "var(--tint-primary)",
                        }}
                      >
                        {item.myhsseId}
                      </span>
                      <span
                        className="rounded-lg px-2 py-0.5 text-xs font-medium"
                        style={{
                          backgroundColor: "var(--bg-surface-secondary)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        {item.workerType}
                      </span>
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {item.companyName ?? "Perusahaan tidak tercatat"} · Dikirim pukul{" "}
                      <span className="apple-tabular">
                        {formatSubmittedTime(item.createdAt)}
                      </span>
                    </p>
                  </div>

                  <div
                    className="inline-flex items-center gap-2 rounded-2xl px-3 py-1.5"
                    style={{
                      backgroundColor: slaBg,
                      color: slaFg,
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <Clock className="h-4 w-4 shrink-0" />
                    <div className="text-right">
                      <p className="apple-tabular text-sm font-bold leading-none">
                        {sla.formatted} / 05:00
                      </p>
                      <p className="mt-0.5 text-[0.6875rem] font-semibold leading-none">
                        {sla.overdue ? "Melewati SLA > 5 menit" : "SLA <= 5 menit"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <ScoreBadge label="Wajah" score={item.faceScore} />
                  <ScoreBadge label="Helm" score={item.helmetScore} />
                  <ScoreBadge label="Rompi" score={item.vestScore} />
                  <ScoreBadge label="Sepatu" score={item.bootsScore} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <AppleButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setSelectedItem(item)}
                  >
                    <Eye className="h-4 w-4" />
                    <span>Periksa Foto APD</span>
                  </AppleButton>

                  <div className="flex flex-wrap items-center gap-2">
                    <AppleButton
                      variant="danger"
                      size="sm"
                      loading={
                        isDecidingThis && decideMutation.variables?.decision === "retake"
                      }
                      disabled={isDecidingThis}
                      onClick={() =>
                        decideMutation.mutate({
                          checkId: item.id,
                          decision: "retake",
                          workerName: item.workerName,
                        })
                      }
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Belum lengkap · minta foto ulang</span>
                    </AppleButton>

                    <AppleButton
                      variant="primary"
                      size="sm"
                      loading={
                        isDecidingThis &&
                        decideMutation.variables?.decision === "approved"
                      }
                      disabled={isDecidingThis}
                      onClick={() =>
                        decideMutation.mutate({
                          checkId: item.id,
                          decision: "approved",
                          workerName: item.workerName,
                        })
                      }
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>APD lengkap · aktifkan akses</span>
                    </AppleButton>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <Dialog.Root
        open={Boolean(selectedItem)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedItem(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className="fixed inset-0 z-50 backdrop-blur-xs"
            style={{ backgroundColor: "rgba(15, 23, 42, 0.55)" }}
          />
          <Dialog.Content
            className="apple-glass fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl p-5 sm:p-6 outline-none"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            {selectedItem ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Dialog.Title
                      className="apple-display text-lg font-bold sm:text-xl"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Tinjau Foto APD · {selectedItem.workerName}
                    </Dialog.Title>
                    <Dialog.Description
                      className="mt-0.5 text-xs sm:text-sm"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {selectedItem.myhsseId} · {selectedItem.workerType}
                      {selectedItem.companyName ? ` · ${selectedItem.companyName}` : ""}
                    </Dialog.Description>
                  </div>

                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Tutup modal foto APD"
                      className="apple-pressable inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer"
                      style={{
                        backgroundColor: "var(--bg-surface-secondary)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </Dialog.Close>
                </div>

                {(() => {
                  const sla = formatElapsedSla(selectedItem.createdAt, nowMs);
                  const slaFg =
                    sla.tone === "danger"
                      ? "var(--k3-danger)"
                      : sla.tone === "warn"
                        ? "var(--k3-warn)"
                        : "var(--k3-safe)";
                  const slaBg =
                    sla.tone === "danger"
                      ? "var(--k3-danger-soft)"
                      : sla.tone === "warn"
                        ? "var(--k3-warn-soft)"
                        : "var(--k3-safe-soft)";

                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs font-semibold"
                      style={{
                        backgroundColor: slaBg,
                        color: slaFg,
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {sla.overdue
                            ? "Melewati target SLA <= 5 menit"
                            : "Dalam target SLA <= 5 menit"}
                        </span>
                      </span>
                      <span className="apple-tabular font-bold">
                        {sla.formatted} / 05:00
                      </span>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <ScoreBadge label="Wajah" score={selectedItem.faceScore} />
                  <ScoreBadge label="Helm" score={selectedItem.helmetScore} />
                  <ScoreBadge label="Rompi" score={selectedItem.vestScore} />
                  <ScoreBadge label="Sepatu" score={selectedItem.bootsScore} />
                </div>

                {photosQuery.isLoading ? (
                  <div
                    className="flex items-center justify-center gap-2 rounded-2xl py-12 text-sm"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Camera className="h-4 w-4 animate-pulse" />
                    <span>Mengambil foto terkompresi dari server...</span>
                  </div>
                ) : photosQuery.isError ? (
                  <div
                    role="alert"
                    className="rounded-2xl p-4 text-sm space-y-2"
                    style={{
                      backgroundColor: "var(--k3-danger-soft)",
                      color: "var(--k3-danger)",
                    }}
                  >
                    <p>
                      Gagal memuat foto:{" "}
                      {photosQuery.error instanceof Error
                        ? photosQuery.error.message
                        : "Kesalahan jaringan"}
                    </p>
                    <AppleButton
                      variant="secondary"
                      size="sm"
                      onClick={() => void photosQuery.refetch()}
                    >
                      Muat Ulang Foto
                    </AppleButton>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div
                      className="rounded-2xl p-3 space-y-2"
                      style={{
                        backgroundColor: "var(--bg-surface-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <p className="text-xs font-semibold">
                        Foto Setengah Badan (Wajah, Helm &amp; Rompi)
                      </p>
                      {photosQuery.data?.selfiePhotoRef ? (
                        <img
                          src={photosQuery.data.selfiePhotoRef}
                          alt={`Foto setengah badan ${selectedItem.workerName}`}
                          className="h-56 w-full rounded-xl object-cover"
                          style={{ backgroundColor: "var(--bg-canvas)" }}
                        />
                      ) : (
                        <div
                          className="flex h-56 items-center justify-center rounded-xl text-xs"
                          style={{ color: "var(--text-tertiary)" }}
                        >
                          Foto tidak tersedia
                        </div>
                      )}
                    </div>

                    <div
                      className="rounded-2xl p-3 space-y-2"
                      style={{
                        backgroundColor: "var(--bg-surface-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <p className="text-xs font-semibold">Foto Sepatu Safety</p>
                      {photosQuery.data?.bootsPhotoRef ? (
                        <img
                          src={photosQuery.data.bootsPhotoRef}
                          alt={`Foto sepatu safety ${selectedItem.workerName}`}
                          className="h-56 w-full rounded-xl object-cover"
                          style={{ backgroundColor: "var(--bg-canvas)" }}
                        />
                      ) : (
                        <div
                          className="flex h-56 items-center justify-center rounded-xl text-xs"
                          style={{ color: "var(--text-tertiary)" }}
                        >
                          Foto tidak tersedia
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div
                  className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <AppleButton
                    variant="danger"
                    size="md"
                    loading={
                      activePendingCheckId === selectedItem.id &&
                      decideMutation.variables?.decision === "retake"
                    }
                    disabled={activePendingCheckId === selectedItem.id}
                    onClick={() =>
                      decideMutation.mutate({
                        checkId: selectedItem.id,
                        decision: "retake",
                        workerName: selectedItem.workerName,
                      })
                    }
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Belum lengkap · minta foto ulang</span>
                  </AppleButton>

                  <AppleButton
                    variant="primary"
                    size="md"
                    loading={
                      activePendingCheckId === selectedItem.id &&
                      decideMutation.variables?.decision === "approved"
                    }
                    disabled={activePendingCheckId === selectedItem.id}
                    onClick={() =>
                      decideMutation.mutate({
                        checkId: selectedItem.id,
                        decision: "approved",
                        workerName: selectedItem.workerName,
                      })
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>APD lengkap · aktifkan akses</span>
                  </AppleButton>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      </section>
      )}

      <DashboardReportQueuePanel isHsse={isHsse} />
      <DashboardCsmsLeaderboard coachingThreshold={calibration?.csmsInductionMinPct} />
      <DashboardAppealsPanel reviewerId={isHsse || user.role === "safety_committee" ? user.id : undefined} isHsse={isHsse} />
      <DashboardInductionEditor key={user.id} drafts={overview.data?.inductionDrafts} isHsse={isHsse} />
    </div>
  );
}
