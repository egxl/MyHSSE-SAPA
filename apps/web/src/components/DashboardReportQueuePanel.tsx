import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReportCategory, ReportDecision } from "@sapa/shared";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  Layers,
  MapPin,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import { ApiError, CURRENT_USER_QUERY_KEY, apiFetch } from "../lib/api";
import { AppleButton, GlassCard } from "../ui/primitives";

const REPORT_QUEUE_POLL_MS = 2500;
export const REPORT_QUEUE_QUERY_KEY = ["reports", "queue"] as const;

export type SanctionSeverity = "light" | "medium" | "heavy";

export interface ReportQueueItem {
  id: string;
  clientId: string;
  reporterId: string | null;
  reporterName: string;
  isAnonymous: boolean;
  reportedTargetUserId: string | null;
  targetName: string | null;
  incidentTime: string;
  zoneId: string;
  zoneName: string;
  category: ReportCategory;
  description: string;
  hasPhoto: boolean;
  mergedGroupId: string | null;
  status: "pending" | ReportDecision;
  isLateShift: boolean;
  sanctionSeverity: SanctionSeverity | null;
  safeWayTip: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
}

export interface ReportQueueGroup {
  id: string;
  mergedGroupId: string;
  zoneId: string;
  zoneCode: string | null;
  zoneName: string;
  category: ReportCategory;
  status: "pending" | ReportDecision;
  incidentTime: string;
  description: string;
  reporterId: string | null;
  reporterName: string;
  isAnonymous: boolean;
  reportedTargetUserId: string | null;
  targetName: string | null;
  hasPhoto: boolean;
  groupCount: number;
  sanctionSeverity: SanctionSeverity | null;
  safeWayTip: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
  reports: ReportQueueItem[];
}

interface ReportQueueResponse {
  items: ReportQueueGroup[];
}

interface ReportPhotoResponse {
  id: string;
  photoRef: string | null;
}

interface ValidateReportResponse {
  validated: boolean;
  mergedGroupId: string | null;
  decision: ReportDecision;
  updatedCount: number;
  validatedBy: string;
  validatedAt: string;
  pointsAwarded: Array<{ reportId: string; userId: string; delta: number }>;
}

interface GroupDraft {
  reportedTargetUserId?: string;
  sanctionSeverity?: "" | SanctionSeverity;
  safeWayTip?: string;
}

interface PanelFeedback {
  tone: "safe" | "warn" | "danger";
  text: string;
}

interface PhotoModalState {
  group: ReportQueueGroup;
  reportId: string;
}

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  ppe_incomplete: "APD tidak lengkap",
  tool_lane_walk: "Berjalan di lajur alat",
  phone_headset: "HP/headset di zona alat",
  near_miss: "Near miss / kondisi tidak aman",
};

const DECISION_META: Record<
  ReportDecision,
  { label: string; fgVar: string; bgVar: string }
> = {
  valid: { label: "Valid", fgVar: "var(--k3-safe)", bgVar: "var(--k3-safe-soft)" },
  invalid: { label: "Tidak valid", fgVar: "var(--k3-warn)", bgVar: "var(--k3-warn-soft)" },
  fake: { label: "Laporan palsu", fgVar: "var(--k3-danger)", bgVar: "var(--k3-danger-soft)" },
};

const SANCTION_LABELS: Record<SanctionSeverity, string> = {
  light: "Ringan (light · −10)",
  medium: "Sedang (medium · −25)",
  heavy: "Berat (heavy · −50)",
};

const FIELD_CLASS =
  "mt-1 block min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--tint-primary)]";

function formatIncidentTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export interface DashboardReportQueuePanelProps {
  isHsse: boolean;
}

/**
 * Tim HSSE `Antrean validasi laporan` panel: live 2.5s polled queue of merged F4 reports,
 * on-demand photo modal, optional violator/sanction/Cara aman controls, and 409-safe validation.
 */
export function DashboardReportQueuePanel({ isHsse }: DashboardReportQueuePanelProps) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, GroupDraft>>({});
  const [feedback, setFeedback] = useState<PanelFeedback | null>(null);
  const [photoModal, setPhotoModal] = useState<PhotoModalState | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const queueQuery = useQuery({
    queryKey: REPORT_QUEUE_QUERY_KEY,
    queryFn: () => apiFetch<ReportQueueResponse>("/api/reports/queue"),
    enabled: isHsse,
    refetchInterval: REPORT_QUEUE_POLL_MS,
  });

  const groups = queueQuery.data?.items ?? [];
  const pendingGroups = groups.filter((group) => group.status === "pending");
  const processedGroups = groups.filter((group) => group.status !== "pending");

  const photoQuery = useQuery({
    queryKey: ["reports", "photo", photoModal?.reportId ?? null],
    queryFn: () =>
      apiFetch<ReportPhotoResponse>(`/api/reports/${photoModal!.reportId}/photo`),
    enabled: Boolean(isHsse && photoModal?.reportId),
    staleTime: 60_000,
  });

  const validateMutation = useMutation({
    mutationFn: (variables: {
      groupId: string;
      reportId: string;
      zoneName: string;
      decision: ReportDecision;
      reportedTargetUserId: string;
      sanctionSeverity: "" | SanctionSeverity;
      safeWayTip: string;
    }) =>
      apiFetch<ValidateReportResponse>(`/api/reports/${variables.reportId}/validate`, {
        method: "POST",
        body: JSON.stringify({
          decision: variables.decision,
          reportedTargetUserId: variables.reportedTargetUserId.trim() || null,
          sanctionSeverity:
            variables.decision === "valid" && variables.sanctionSeverity
              ? variables.sanctionSeverity
              : null,
          safeWayTip: variables.safeWayTip.trim() || null,
        }),
      }),
    onSuccess: (data, variables) => {
      const totalDelta = data.pointsAwarded.reduce((sum, entry) => sum + entry.delta, 0);
      const pointsText =
        data.pointsAwarded.length > 0
          ? ` Total poin: ${totalDelta > 0 ? `+${totalDelta}` : totalDelta}.`
          : "";

      const decisionText =
        variables.decision === "valid"
          ? `Laporan di ${variables.zoneName} divalidasi (${data.updatedCount} laporan).${pointsText}`
          : variables.decision === "invalid"
            ? `Laporan di ${variables.zoneName} ditandai tidak valid (${data.updatedCount} laporan).`
            : `Laporan di ${variables.zoneName} ditandai laporan palsu (${data.updatedCount} laporan).${pointsText}`;

      setFeedback({ tone: variables.decision === "valid" ? "safe" : "warn", text: decisionText });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[variables.groupId];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
    },
    onError: (err, variables) => {
      if (err instanceof ApiError && (err.status === 409 || err.code === "ALREADY_VALIDATED")) {
        setFeedback({
          tone: "warn",
          text: `Kelompok laporan di ${variables.zoneName} sudah divalidasi sebelumnya. Antrean diperbarui.`,
        });
        void queryClient.invalidateQueries({ queryKey: ["reports"] });
        return;
      }

      if (err instanceof ApiError && err.code === "INVALID_TARGET_USER") {
        setFeedback({
          tone: "danger",
          text: "ID pelanggar tidak ditemukan. Periksa ID pengguna (mis. user-joko, user-budi, user-andi) atau kosongkan kolom.",
        });
        return;
      }

      setFeedback({
        tone: "danger",
        text:
          err instanceof Error
            ? `Gagal memvalidasi laporan: ${err.message}`
            : "Gagal menyimpan hasil validasi laporan.",
      });
    },
  });

  if (!isHsse) {
    return null;
  }

  const getDraft = (group: ReportQueueGroup) => {
    const saved = drafts[group.mergedGroupId];
    return {
      reportedTargetUserId: saved?.reportedTargetUserId ?? group.reportedTargetUserId ?? "",
      sanctionSeverity: saved?.sanctionSeverity ?? "",
      safeWayTip: saved?.safeWayTip ?? "",
    };
  };

  const updateDraft = (groupId: string, patch: Partial<GroupDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [groupId]: { ...prev[groupId], ...patch },
    }));
  };

  const openPhotoForGroup = (group: ReportQueueGroup) => {
    const firstPhotoReport = group.reports.find((r) => r.hasPhoto) ?? group.reports[0];
    if (!firstPhotoReport) {
      return;
    }
    setPhotoModal({ group, reportId: firstPhotoReport.id });
  };

  const activePendingGroupId = validateMutation.isPending
    ? validateMutation.variables?.groupId
    : null;

  return (
    <section aria-label="Antrean validasi laporan" className="space-y-4">
      <GlassCard padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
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
                    pendingGroups.length > 0 ? "var(--k3-warn-soft)" : "var(--k3-safe-soft)",
                  color: pendingGroups.length > 0 ? "var(--k3-warn)" : "var(--k3-safe)",
                }}
              >
                <Layers className="h-3 w-3" />
                <span>Penggabungan otomatis 60 menit</span>
              </span>
            </div>
            <h2 className="apple-display text-2xl font-bold">Antrean validasi laporan</h2>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              Tinjau laporan Tegur / lapor &amp; near miss dari lapangan. Foto bukti diambil saat
              dibuka agar pembaruan antrean tetap ringan.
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
                Menunggu Validasi
              </p>
              <p className="apple-display apple-tabular text-2xl font-bold">
                {pendingGroups.length}
              </p>
            </div>
            <AppleButton
              variant="secondary"
              size="sm"
              loading={queueQuery.isFetching}
              onClick={() => void queueQuery.refetch()}
              aria-label="Muat ulang antrean validasi laporan"
            >
              <RefreshCw className="h-4 w-4" />
              <span className="hidden sm:inline">Muat Ulang</span>
            </AppleButton>
          </div>
        </div>
      </GlassCard>

      <datalist id="hsse-report-targets">
        <option value="user-joko">Joko S. (MH-27-04812)</option>
        <option value="user-budi">Budi Santoso (MH-27-05104)</option>
        <option value="user-andi">Andi Wijaya (MH-27-06219)</option>
      </datalist>

      {feedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor:
              feedback.tone === "safe"
                ? "var(--k3-safe-soft)"
                : feedback.tone === "warn"
                  ? "var(--k3-warn-soft)"
                  : "var(--k3-danger-soft)",
            color:
              feedback.tone === "safe"
                ? "var(--k3-safe)"
                : feedback.tone === "warn"
                  ? "var(--k3-warn)"
                  : "var(--k3-danger)",
            border: "1px solid var(--border-subtle)",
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
            aria-label="Tutup notifikasi validasi laporan"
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
              Gagal memuat antrean laporan:{" "}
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
            Memuat antrean validasi laporan...
          </p>
        </GlassCard>
      ) : pendingGroups.length === 0 ? (
        <GlassCard padding="lg" className="text-center space-y-2 py-8">
          <div
            className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "var(--k3-safe-soft)",
              color: "var(--k3-safe)",
            }}
          >
            <ClipboardList className="h-6 w-6" />
          </div>
          <h3 className="apple-display text-lg font-bold">
            Tidak ada laporan menunggu validasi
          </h3>
          <p
            className="mx-auto max-w-md text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Laporan baru dari pekerja akan muncul otomatis di sini dalam 2,5 detik dan digabung
            bila zona &amp; kategori sama dalam 60 menit.
          </p>
        </GlassCard>
      ) : (
        <div className="grid gap-4">
          {pendingGroups.map((group) => {
            const draft = getDraft(group);
            const isValidatingThis = activePendingGroupId === group.mergedGroupId;
            const hasLateShift = group.reports.some((r) => r.isLateShift);
            const photoCount = group.reports.filter((r) => r.hasPhoto).length;

            return (
              <GlassCard key={group.mergedGroupId} padding="md" className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-lg px-2.5 py-0.5 text-xs font-bold"
                        style={{
                          backgroundColor: "var(--k3-warn-soft)",
                          color: "var(--k3-warn)",
                        }}
                      >
                        {CATEGORY_LABELS[group.category]}
                      </span>
                      {group.groupCount > 1 ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-bold"
                          style={{
                            backgroundColor: "var(--tint-primary-soft)",
                            color: "var(--tint-primary)",
                          }}
                        >
                          <Layers className="h-3 w-3" />
                          <span>{group.groupCount}x laporan digabung</span>
                        </span>
                      ) : null}
                      {hasLateShift ? (
                        <span
                          className="rounded-lg px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--bg-surface-secondary)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          Lewat 1 shift (50%)
                        </span>
                      ) : null}
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                        <MapPin
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                          style={{ color: "var(--tint-primary)" }}
                        />
                        <span>
                          {group.zoneName}
                          {group.zoneCode ? ` (${group.zoneCode})` : ""}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 apple-tabular">
                        <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{formatIncidentTime(group.incidentTime)}</span>
                      </span>
                      <span>
                        Pelapor: <strong>{group.reporterName}</strong>
                      </span>
                      {group.targetName ? (
                        <span className="inline-flex items-center gap-1">
                          <UserCheck aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>
                            Terlapor: <strong>{group.targetName}</strong>
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {group.hasPhoto ? (
                    <AppleButton
                      variant="secondary"
                      size="sm"
                      onClick={() => openPhotoForGroup(group)}
                    >
                      <Eye className="h-4 w-4" />
                      <span>
                        Lihat Foto Bukti{photoCount > 1 ? ` (${photoCount})` : ""}
                      </span>
                    </AppleButton>
                  ) : null}
                </div>

                <p className="text-sm leading-relaxed" style={{ color: "var(--text-primary)" }}>
                  {group.description}
                </p>

                {group.groupCount > 1 ? (
                  <div
                    className="rounded-2xl p-3 space-y-2"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <p
                      className="text-xs font-semibold uppercase tracking-wider"
                      style={{ color: "var(--text-tertiary)" }}
                    >
                      Rincian {group.groupCount} laporan tergabung
                    </p>
                    <ul className="space-y-1.5 text-xs">
                      {group.reports.map((child) => (
                        <li
                          key={child.id}
                          className="flex flex-wrap items-baseline justify-between gap-2"
                        >
                          <span style={{ color: "var(--text-primary)" }}>
                            <strong>{child.reporterName}</strong>: {child.description}
                          </span>
                          <span
                            className="apple-tabular shrink-0"
                            style={{ color: "var(--text-tertiary)" }}
                          >
                            {formatIncidentTime(child.incidentTime)}
                            {child.isLateShift ? " · >1 shift" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-semibold">
                    Pelanggar (ID pengguna, opsional)
                    <input
                      type="text"
                      list="hsse-report-targets"
                      className={FIELD_CLASS}
                      placeholder="Contoh: user-andi"
                      disabled={isValidatingThis}
                      value={draft.reportedTargetUserId}
                      onChange={(e) =>
                        updateDraft(group.mergedGroupId, {
                          reportedTargetUserId: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label className="block text-xs font-semibold">
                    Sanksi pelanggar (saat Valid)
                    <select
                      className={FIELD_CLASS}
                      disabled={isValidatingThis}
                      value={draft.sanctionSeverity}
                      onChange={(e) =>
                        updateDraft(group.mergedGroupId, {
                          sanctionSeverity: e.target.value as "" | SanctionSeverity,
                        })
                      }
                    >
                      <option value="">Tanpa sanksi</option>
                      <option value="light">{SANCTION_LABELS.light}</option>
                      <option value="medium">{SANCTION_LABELS.medium}</option>
                      <option value="heavy">{SANCTION_LABELS.heavy}</option>
                    </select>
                  </label>

                  <label className="block text-xs font-semibold">
                    Tips Cara aman (opsional)
                    <input
                      type="text"
                      className={FIELD_CLASS}
                      placeholder="Saran perilaku aman..."
                      disabled={isValidatingThis}
                      value={draft.safeWayTip}
                      onChange={(e) =>
                        updateDraft(group.mergedGroupId, { safeWayTip: e.target.value })
                      }
                    />
                  </label>
                </div>

                {group.category === "near_miss" ? (
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Catatan: Near miss anonim melindungi pelapor dan tidak dikenai pengurangan poin
                    laporan palsu.
                  </p>
                ) : null}

                <div
                  className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <AppleButton
                    variant="danger"
                    size="sm"
                    loading={
                      isValidatingThis && validateMutation.variables?.decision === "fake"
                    }
                    disabled={isValidatingThis}
                    onClick={() =>
                      validateMutation.mutate({
                        groupId: group.mergedGroupId,
                        reportId: group.id,
                        zoneName: group.zoneName,
                        decision: "fake",
                        reportedTargetUserId: draft.reportedTargetUserId,
                        sanctionSeverity: "",
                        safeWayTip: draft.safeWayTip,
                      })
                    }
                  >
                    <ShieldAlert className="h-4 w-4" />
                    <span>Laporan palsu · −20</span>
                  </AppleButton>

                  <AppleButton
                    variant="secondary"
                    size="sm"
                    loading={
                      isValidatingThis && validateMutation.variables?.decision === "invalid"
                    }
                    disabled={isValidatingThis}
                    onClick={() =>
                      validateMutation.mutate({
                        groupId: group.mergedGroupId,
                        reportId: group.id,
                        zoneName: group.zoneName,
                        decision: "invalid",
                        reportedTargetUserId: draft.reportedTargetUserId,
                        sanctionSeverity: "",
                        safeWayTip: draft.safeWayTip,
                      })
                    }
                  >
                    <span>Tidak valid</span>
                  </AppleButton>

                  <AppleButton
                    variant="primary"
                    size="sm"
                    loading={
                      isValidatingThis && validateMutation.variables?.decision === "valid"
                    }
                    disabled={isValidatingThis}
                    onClick={() =>
                      validateMutation.mutate({
                        groupId: group.mergedGroupId,
                        reportId: group.id,
                        zoneName: group.zoneName,
                        decision: "valid",
                        reportedTargetUserId: draft.reportedTargetUserId,
                        sanctionSeverity: draft.sanctionSeverity,
                        safeWayTip: draft.safeWayTip,
                      })
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Valid · pelapor +15</span>
                  </AppleButton>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {processedGroups.length > 0 ? (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">
              Riwayat validasi laporan ({processedGroups.length})
            </p>
            <AppleButton
              variant="ghost"
              size="sm"
              onClick={() => setShowHistory((prev) => !prev)}
            >
              {showHistory ? "Sembunyikan riwayat" : "Tampilkan riwayat"}
            </AppleButton>
          </div>

          {showHistory ? (
            <div className="grid gap-2.5">
              {processedGroups.map((group) => {
                const decisionMeta =
                  group.status !== "pending" ? DECISION_META[group.status] : null;
                return (
                  <div
                    key={group.mergedGroupId}
                    className="rounded-2xl p-3 space-y-1.5"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {decisionMeta ? (
                          <span
                            className="rounded-full px-2.5 py-0.5 font-bold"
                            style={{
                              backgroundColor: decisionMeta.bgVar,
                              color: decisionMeta.fgVar,
                            }}
                          >
                            {decisionMeta.label}
                          </span>
                        ) : null}
                        <span className="font-semibold">
                          {CATEGORY_LABELS[group.category]} · {group.zoneName}
                        </span>
                        {group.groupCount > 1 ? (
                          <span style={{ color: "var(--text-tertiary)" }}>
                            ({group.groupCount}x digabung)
                          </span>
                        ) : null}
                        {group.sanctionSeverity ? (
                          <span
                            className="rounded-lg px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: "var(--k3-danger-soft)",
                              color: "var(--k3-danger)",
                            }}
                          >
                            Sanksi: {group.sanctionSeverity}
                          </span>
                        ) : null}
                      </div>
                      {group.hasPhoto ? (
                        <AppleButton
                          variant="ghost"
                          size="sm"
                          onClick={() => openPhotoForGroup(group)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Foto</span>
                        </AppleButton>
                      ) : null}
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {group.description}
                      {group.safeWayTip ? ` · Cara aman: "${group.safeWayTip}"` : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}
        </GlassCard>
      ) : null}

      <Dialog.Root
        open={Boolean(photoModal)}
        onOpenChange={(open) => {
          if (!open) {
            setPhotoModal(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className="fixed inset-0 z-50 backdrop-blur-xs"
            style={{ backgroundColor: "rgba(15, 23, 42, 0.55)" }}
          />
          <Dialog.Content
            className="apple-glass fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl p-5 sm:p-6 outline-none"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            {photoModal ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Dialog.Title
                      className="apple-display text-lg font-bold sm:text-xl"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Foto Bukti Laporan · {photoModal.group.zoneName}
                    </Dialog.Title>
                    <Dialog.Description
                      className="mt-0.5 text-xs sm:text-sm"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {CATEGORY_LABELS[photoModal.group.category]} ·{" "}
                      {formatIncidentTime(photoModal.group.incidentTime)} · Pelapor:{" "}
                      {photoModal.group.reporterName}
                    </Dialog.Description>
                  </div>

                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Tutup modal foto laporan"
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
                  const photoReports = photoModal.group.reports.filter((r) => r.hasPhoto);
                  if (photoReports.length <= 1) {
                    return null;
                  }
                  return (
                    <div className="flex flex-wrap gap-2">
                      {photoReports.map((child, idx) => (
                        <AppleButton
                          key={child.id}
                          size="sm"
                          variant={photoModal.reportId === child.id ? "primary" : "secondary"}
                          onClick={() =>
                            setPhotoModal({ group: photoModal.group, reportId: child.id })
                          }
                        >
                          Foto #{idx + 1} ({child.reporterName})
                        </AppleButton>
                      ))}
                    </div>
                  );
                })()}

                {photoQuery.isLoading ? (
                  <div
                    className="flex items-center justify-center gap-2 rounded-2xl py-12 text-sm"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Camera className="h-4 w-4 animate-pulse" />
                    <span>Mengambil foto bukti terkompresi dari server...</span>
                  </div>
                ) : photoQuery.isError ? (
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
                      {photoQuery.error instanceof Error
                        ? photoQuery.error.message
                        : "Kesalahan jaringan"}
                    </p>
                    <AppleButton
                      variant="secondary"
                      size="sm"
                      onClick={() => void photoQuery.refetch()}
                    >
                      Muat Ulang Foto
                    </AppleButton>
                  </div>
                ) : photoQuery.data?.photoRef ? (
                  <div
                    className="rounded-2xl p-3 space-y-2"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <img
                      src={photoQuery.data.photoRef}
                      alt={`Foto bukti ${CATEGORY_LABELS[photoModal.group.category]} di ${photoModal.group.zoneName}`}
                      className="max-h-80 w-full rounded-xl object-contain"
                      style={{ backgroundColor: "var(--bg-canvas)" }}
                    />
                  </div>
                ) : (
                  <div
                    className="flex h-48 items-center justify-center rounded-2xl text-sm"
                    style={{
                      backgroundColor: "var(--bg-surface-secondary)",
                      color: "var(--text-tertiary)",
                    }}
                  >
                    Foto bukti tidak tersedia pada laporan ini.
                  </div>
                )}
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
