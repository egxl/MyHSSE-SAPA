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
  ImageOff,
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
import { AnimatePresence } from "motion/react";
import { AppleButton, GlassCard, PhotoLightbox, QueueItem } from "../ui/primitives";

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
  // Past an hour, mm:ss reads as noise ("431:13"); show hours and minutes instead.
  const formatted = mins >= 60
    ? `${Math.floor(mins / 60)}j ${String(mins % 60).padStart(2, "0")}m`
    : `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
  label: string;
} {
  if (score >= DEFAULT_CALIBRATION.ppeThresholds.pass) {
    return {
      fgVar: "var(--k3-safe)",
      label: "Lolos",
    };
  }
  if (score >= DEFAULT_CALIBRATION.ppeThresholds.review) {
    return {
      fgVar: "var(--k3-warn)",
      label: "Ragu",
    };
  }
  return {
    fgVar: "var(--k3-danger)",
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
      className="flex items-center justify-between gap-2 rounded-[10px] px-3 py-2"
      style={{ backgroundColor: "var(--fill)" }}
    >
      <span className="type-footnote font-medium" style={{ color: "var(--text-secondary)" }}>
        {label}
      </span>
      <span className="type-footnote font-semibold apple-tabular" style={{ color: tone.fgVar }}>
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
  const [lightboxPhoto, setLightboxPhoto] = useState<{ src: string; alt: string; caption: string } | null>(null);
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
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
          <h2 className="type-title-3">Masuk Diperlukan</h2>
        </div>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
          <h2 className="type-title-3">
            Akses khusus Dashboard K3
          </h2>
        </div>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
      <DashboardKpiStrip kpis={overview.data?.kpis} trends={overview.data?.trends7d} />
      <DashboardWeatherPanel key={`weather-${user.id}`} isHsse={isHsse} gustKnotsAlert={calibration?.gustKnotsAlert} />
      <DashboardHeatmapPanel zones={overview.data?.heatmapZones} dangerZones={overview.data?.dangerZones} />
      <DashboardDangerZonePanel zones={overview.data?.dangerZones} chronology={overview.data?.incidentChronologies90d} />

      {canReviewQueue && (
      <section aria-label="Cek APD perlu ditinjau" className="space-y-5">
      <GlassCard padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 type-footnote" style={{ color: "var(--text-secondary)" }}>
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>Diperbarui tiap 2,5 dtk · </span>
              <span style={{ color: items.length > 0 ? "var(--k3-warn)" : "var(--text-secondary)" }}>
                Target SLA &le; 5 menit
              </span>
            </p>
            <h2 className="type-title-1">Cek APD perlu ditinjau</h2>
            <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
              Antrean hasil AI kamera berkeyakinan sedang (<code>ragu</code>) yang menunggu
              verifikasi Petugas Gate sebelum pekerja melanjutkan ke F2b.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                Menunggu tinjauan
              </p>
              <p className="type-large-title apple-tabular">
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
          className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 type-subhead font-medium"
          style={{
            backgroundColor:
              feedbackBanner.tone === "warn"
                ? "var(--k3-warn-soft)"
                : feedbackBanner.tone === "danger"
                  ? "var(--k3-danger-soft)"
                  : "var(--bg-surface)",
            color:
              feedbackBanner.tone === "safe"
                ? "var(--k3-safe)"
                : feedbackBanner.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-danger)",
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
              backgroundColor: "var(--fill)",
              color: "var(--k3-safe)",
            }}
          >
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h3 className="type-title-3">
            Tidak ada antrean cek APD saat ini
          </h3>
          <p
            className="mx-auto max-w-md type-subhead"
            style={{ color: "var(--text-secondary)" }}
          >
            Semua pemeriksaan APD telah tertangani. Pengajuan baru dengan status AI{" "}
            <code>ragu</code> akan muncul otomatis di sini dalam 2,5 detik.
          </p>
        </GlassCard>
      ) : (
        <div className="grid gap-4">
          <AnimatePresence mode="popLayout" initial={false}>
          {items.map((item) => {
            const sla = formatElapsedSla(item.createdAt, nowMs);
            const slaFg =
              sla.tone === "danger"
                ? "var(--k3-danger)"
                : sla.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-safe)";
            const isDecidingThis = activePendingCheckId === item.id;

            return (
              <QueueItem key={item.id}>
              <GlassCard padding="md" className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="type-headline">
                        {item.workerName}
                      </h3>
                      <span
                        className="type-footnote font-semibold apple-tabular"
                        style={{ color: "var(--tint-primary)" }}
                      >
                        {item.myhsseId}
                      </span>
                      <span
                        className="type-footnote"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        · {item.workerType}
                      </span>
                    </div>
                    <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
                      {item.companyName ?? "Perusahaan tidak tercatat"} · Dikirim pukul{" "}
                      <span className="apple-tabular">
                        {formatSubmittedTime(item.createdAt)}
                      </span>
                    </p>
                  </div>

                  <div
                    className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5"
                    style={{
                      backgroundColor: "var(--fill)",
                      color: slaFg,
                    }}
                  >
                    <Clock className="h-4 w-4 shrink-0" />
                    <div className="text-right">
                      <p className="apple-tabular type-subhead font-bold leading-none">
                        {sla.formatted} / 05:00
                      </p>
                      <p className="mt-0.5 type-caption font-semibold leading-none">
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
              </QueueItem>
            );
          })}
          </AnimatePresence>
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
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content
            className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-5 sm:p-6 outline-none"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            {selectedItem ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Dialog.Title
                      className="type-title-3"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Tinjau Foto APD · {selectedItem.workerName}
                    </Dialog.Title>
                    <Dialog.Description
                      className="mt-0.5 type-footnote sm:type-subhead"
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
                        backgroundColor: "var(--fill)",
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

                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 type-footnote font-semibold"
                      style={{
                        backgroundColor: "var(--fill)",
                        color: slaFg,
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
                    className="flex items-center justify-center gap-2 rounded-xl py-12 type-subhead"
                    style={{
                      backgroundColor: "var(--fill)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Camera className="h-4 w-4" />
                    <span>Mengambil foto terkompresi dari server...</span>
                  </div>
                ) : photosQuery.isError ? (
                  <div
                    role="alert"
                    className="rounded-xl p-4 type-subhead space-y-2"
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
                    <div className="space-y-1.5">
                      <p className="type-footnote font-semibold">
                        Foto Setengah Badan (Wajah, Helm &amp; Rompi)
                      </p>
                      {photosQuery.data?.selfiePhotoRef ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              src: photosQuery.data!.selfiePhotoRef,
                              alt: `Foto setengah badan ${selectedItem.workerName}`,
                              caption: `${selectedItem.workerName} · Setengah Badan`,
                            })
                          }
                          className="block w-full aspect-[3/4] overflow-hidden rounded-xl bg-black cursor-zoom-in"
                          aria-label={`Perbesar foto setengah badan ${selectedItem.workerName}`}
                        >
                          <img
                            src={photosQuery.data.selfiePhotoRef}
                            alt={`Foto setengah badan ${selectedItem.workerName}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-contain"
                          />
                        </button>
                      ) : (
                        <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--fill)]">
                          <ImageOff aria-hidden="true" className="h-6 w-6 text-[var(--text-tertiary)]" />
                          <span className="type-footnote text-[var(--text-secondary)]">Foto tidak tersedia</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <p className="type-footnote font-semibold">Foto Sepatu Safety</p>
                      {photosQuery.data?.bootsPhotoRef ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              src: photosQuery.data!.bootsPhotoRef,
                              alt: `Foto sepatu safety ${selectedItem.workerName}`,
                              caption: `${selectedItem.workerName} · Sepatu Safety`,
                            })
                          }
                          className="block w-full aspect-[4/3] overflow-hidden rounded-xl bg-black cursor-zoom-in"
                          aria-label={`Perbesar foto sepatu safety ${selectedItem.workerName}`}
                        >
                          <img
                            src={photosQuery.data.bootsPhotoRef}
                            alt={`Foto sepatu safety ${selectedItem.workerName}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-contain"
                          />
                        </button>
                      ) : (
                        <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--fill)]">
                          <ImageOff aria-hidden="true" className="h-6 w-6 text-[var(--text-tertiary)]" />
                          <span className="type-footnote text-[var(--text-secondary)]">Foto tidak tersedia</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div
                  className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t-[0.5px]"
                  style={{ borderColor: "var(--separator)" }}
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
      <DashboardInductionEditor key={`induction-${user.id}`} drafts={overview.data?.inductionDrafts} isHsse={isHsse} />

      <PhotoLightbox
        open={Boolean(lightboxPhoto)}
        onOpenChange={(open) => {
          if (!open) setLightboxPhoto(null);
        }}
        src={lightboxPhoto?.src}
        alt={lightboxPhoto?.alt ?? "Foto APD"}
        caption={lightboxPhoto?.caption}
      />
    </div>
  );
}
