import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  HardHat,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { AccessStatus, PpeAiOutcome, PpeScores } from "@sapa/shared";
import { CameraCapture } from "../components/CameraCapture";
import {
  ApiError,
  CURRENT_USER_QUERY_KEY,
  IS_DEMO_SIM_ENABLED,
  apiFetch,
  useCurrentUser,
  useSimPreset,
  type SimAiPreset,
} from "../lib/api";
import { AppleButton, GlassCard, SectionHeader, StatusLabel } from "../ui/primitives";
import { VerdictCard } from "../components/VerdictCard";

interface InductionStatusResponse {
  accessStatus: AccessStatus;
  active: boolean;
  expiresAt: string | null;
  session: {
    id: string;
    status: string;
    ppeCheckId: string | null;
    expiresAt: string | null;
  } | null;
  latestPpeCheck: {
    id: string;
    aiOutcome: PpeAiOutcome;
    gateDecision: "approved" | "retake" | null;
    reviewedAt: string | null;
    createdAt: string;
  } | null;
}

interface PpeCheckResponse {
  shortCircuited: boolean;
  active: boolean;
  aiOutcome?: PpeAiOutcome;
  ppeCheckId?: string;
  sessionId?: string | null;
  expiresAt?: string | null;
}

const SIM_SCORES_BY_PRESET: Record<SimAiPreset, PpeScores> = {
  lolos: { face: 0.92, helmet: 0.94, vest: 0.91, boots: 0.9 },
  ragu: { face: 0.85, helmet: 0.62, vest: 0.65, boots: 0.7 },
  tidak_lengkap: { face: 0.88, helmet: 0.3, vest: 0.35, boots: 0.4 },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "-";
  }
  try {
    return new Date(iso).toLocaleString("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

/**
 * Screens 2 & 3 (F2a): Half-body + safety boots capture, PPE checklist, -10 disclaimer,
 * AI/Gate routing (`lolos`, `ragu` polling, `incomplete` retake, `403 ACCESS_BLOCKED`, 24h short-circuit).
 */
export function F2aPpeCheckPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isLoading: userLoading } = useCurrentUser();
  const { preset } = useSimPreset();

  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [selfieSimulated, setSelfieSimulated] = useState(false);
  const [bootsDataUrl, setBootsDataUrl] = useState<string | null>(null);
  const [bootsSimulated, setBootsSimulated] = useState(false);
  const [helmetChecked, setHelmetChecked] = useState(true);
  const [vestChecked, setVestChecked] = useState(true);
  const [bootsChecked, setBootsChecked] = useState(true);
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  const [blockedError, setBlockedError] = useState(false);
  const [shortCircuitedExpiry, setShortCircuitedExpiry] = useState<string | null>(null);
  const [incompleteAlert, setIncompleteAlert] = useState<string | null>(null);
  const [waitingSessionId, setWaitingSessionId] = useState<string | null>(null);
  const [retakeMode, setRetakeMode] = useState(false);
  /** Set when AI passes the PPE check: the verdict card shows, then routes to F2b. */
  const [passedSessionId, setPassedSessionId] = useState<string | null | undefined>(undefined);

  const statusQuery = useQuery({
    queryKey: ["induction", "status"],
    queryFn: () => apiFetch<InductionStatusResponse>("/api/induction/status"),
    enabled: Boolean(user),
    refetchInterval: (query) => {
      const data = query.state.data;
      const isPendingGate =
        Boolean(waitingSessionId) ||
        (data?.latestPpeCheck?.aiOutcome === "review" &&
          data.latestPpeCheck.gateDecision === null &&
          data.session?.status === "in_progress");
      return isPendingGate ? 2500 : false;
    },
  });

  const ppeMutation = useMutation({
    mutationFn: () => {
      const usedSimulatedPhoto = selfieSimulated || bootsSimulated;
      const effectivePreset: SimAiPreset = usedSimulatedPhoto ? "lolos" : preset;
      return apiFetch<PpeCheckResponse>("/api/induction/ppe-check", {
        method: "POST",
        body: JSON.stringify({
          selfieDataUrl,
          bootsDataUrl,
          checklist: {
            face: true,
            helmet: helmetChecked,
            vest: vestChecked,
            boots: bootsChecked,
          },
          declarationAccepted: true,
          ...(IS_DEMO_SIM_ENABLED ? { simScores: SIM_SCORES_BY_PRESET[effectivePreset] } : {}),
        }),
      });
    },
    onSuccess: (data) => {
      setRetakeMode(false);
      void queryClient.invalidateQueries({ queryKey: ["induction", "status"] });
      void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });

      if (data.shortCircuited) {
        setShortCircuitedExpiry(data.expiresAt ?? null);
        return;
      }

      if (data.aiOutcome === "passed") {
        setPassedSessionId(data.sessionId ?? null);
        return;
      }

      if (data.aiOutcome === "review") {
        setWaitingSessionId(data.sessionId ?? "pending");
        setIncompleteAlert(null);
        return;
      }

      if (data.aiOutcome === "incomplete") {
        setIncompleteAlert(
          "AI mendeteksi APD tidak lengkap atau foto kurang jelas (Helm, Rompi, atau Sepatu Safety).",
        );
      }
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403 && err.code === "ACCESS_BLOCKED") {
        setBlockedError(true);
        void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
      }
    },
  });

  const statusData = statusQuery.data;
  const isBlocked =
    blockedError ||
    user?.accessStatus === "blocked" ||
    statusData?.accessStatus === "blocked";

  const isActive24h = Boolean(statusData?.active || shortCircuitedExpiry);
  const effectiveExpiry = shortCircuitedExpiry ?? statusData?.expiresAt ?? null;

  const latestCheck = statusData?.latestPpeCheck;
  const isGateApproved =
    !retakeMode &&
    latestCheck?.aiOutcome === "review" &&
    latestCheck.gateDecision === "approved" &&
    statusData?.session?.status === "in_progress";

  const isGateRetake =
    !retakeMode &&
    latestCheck?.aiOutcome === "review" &&
    latestCheck.gateDecision === "retake";

  const isWaitingForGate =
    !retakeMode &&
    !isActive24h &&
    !isGateApproved &&
    !isGateRetake &&
    (Boolean(waitingSessionId) ||
      (latestCheck?.aiOutcome === "review" &&
        latestCheck.gateDecision === null &&
        statusData?.session?.status === "in_progress"));

  useEffect(() => {
    if (isGateApproved && waitingSessionId) {
      setWaitingSessionId(null);
    }
  }, [isGateApproved, waitingSessionId]);

  const handleResetForRetake = () => {
    setSelfieDataUrl(null);
    setSelfieSimulated(false);
    setBootsDataUrl(null);
    setBootsSimulated(false);
    setIncompleteAlert(null);
    setWaitingSessionId(null);
    setRetakeMode(true);
  };

  if (passedSessionId !== undefined) {
    return (
      <VerdictCard
        tone="safe"
        title="APD lengkap"
        detail="Helm, rompi, dan sepatu safety terdeteksi. Lanjut ke briefing & kuis induksi."
        onDone={() => navigate("/f2b", { state: { sessionId: passedSessionId } })}
      />
    );
  }

  if (userLoading) {
    return (
      <GlassCard>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Memuat status pemeriksaan APD...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h2 className="type-title-3">Masuk Diperlukan</h2>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Silakan masuk menggunakan ID MyHSSE Anda untuk melanjutkan cek APD (F2a).
        </p>
        <AppleButton onClick={() => navigate("/login")}>Ke Halaman Masuk</AppleButton>
      </GlassCard>
    );
  }

  if (user.accessStatus === "unverified") {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-warn)" }}>
            <ShieldAlert className="h-6 w-6 shrink-0" />
            <h1 className="type-title-2">Verifikasi F1 Diperlukan</h1>
          </div>
          <StatusLabel status={user.accessStatus} />
        </div>
        <p className="type-subhead leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          Anda harus menyelesaikan verifikasi identitas MyHSSE dan uji liveness wajah (F1) terlebih
          dahulu sebelum melakukan pemeriksaan APD harian (F2a).
        </p>
        <AppleButton fullWidth onClick={() => navigate("/f1")}>
          Kembali ke Registrasi F1
        </AppleButton>
      </GlassCard>
    );
  }

  if (isBlocked) {
    return (
      <GlassCard
        padding="lg"
        className="space-y-3"
        style={{ backgroundColor: "var(--k3-danger-soft)" }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-danger)" }}>
            <ShieldAlert className="h-6 w-6 shrink-0" />
            <h1 className="type-title-2">Akses Diblokir</h1>
          </div>
          <StatusLabel status="blocked" />
        </div>
        <p className="type-subhead leading-relaxed" style={{ color: "var(--text-primary)" }}>
          Akses kerja Anda saat ini sedang dibekukan (<code>403 ACCESS_BLOCKED</code>). Pemeriksaan APD tidak
          dapat dilanjutkan secara mandiri.
        </p>
        <p className="type-footnote" style={{ color: "var(--text-secondary)" }}>
          Hubungi <strong>Tim HSSE Terminal</strong> untuk verifikasi dan pemulihan akses.
        </p>
      </GlassCard>
    );
  }

  if (isActive24h) {
    return (
      <GlassCard padding="lg" className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
            <ShieldCheck className="h-6 w-6 shrink-0" />
            <h1 className="type-title-2">
              Akses tetap aktif (maks. 24 jam)
            </h1>
          </div>
          <StatusLabel status="active" />
        </div>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Induksi harian dan pemeriksaan APD Anda masih berlaku hingga{" "}
          <strong>{formatDateTime(effectiveExpiry)}</strong>.
        </p>
        <AppleButton fullWidth onClick={() => navigate("/worker")}>
          Buka Beranda Pekerja
        </AppleButton>
      </GlassCard>
    );
  }

  if (isGateApproved) {
    return (
      <GlassCard padding="lg" className="space-y-4">
        <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
          <CheckCircle2 className="h-6 w-6 shrink-0" />
          <h1 className="type-title-2">APD Disetujui Petugas Gate</h1>
        </div>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Petugas Gate telah memverifikasi foto APD Anda. Lanjutkan ke Briefing Cuaca &amp; Kuis (F2b)
          untuk mengaktifkan akses kerja 24 jam.
        </p>
        <AppleButton
          variant="primary"
          size="lg"
          fullWidth
          onClick={() => navigate("/f2b", { state: { sessionId: statusData?.session?.id } })}
        >
          Lanjut ke Induksi (F2b)
        </AppleButton>
      </GlassCard>
    );
  }

  if (isWaitingForGate) {
    return (
      <GlassCard padding="lg" className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-warn)" }}>
            <Clock className="h-6 w-6 shrink-0" />
            <h1 className="type-title-2">Menunggu Petugas Gate</h1>
          </div>
          <StatusLabel status={user.accessStatus} />
        </div>
        <p className="type-subhead leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          Hasil AI berada pada ambang ragu-ragu (<em>review</em>). Foto Anda telah masuk ke antrean
          Petugas Gate (target verifikasi <strong>&le; 5 menit</strong>).
        </p>
        <div
          className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 type-footnote font-medium"
          style={{
            backgroundColor: "var(--k3-warn-soft)",
            color: "var(--k3-warn)",
          }}
        >
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin"
          />
          <span>Memeriksa keputusan Petugas Gate secara otomatis...</span>
        </div>
      </GlassCard>
    );
  }

  const allChecklistChecked = helmetChecked && vestChecked && bootsChecked;
  const canSubmit =
    Boolean(selfieDataUrl) &&
    Boolean(bootsDataUrl) &&
    allChecklistChecked &&
    declarationAccepted;

  return (
    <div className="space-y-5">
      <div>
        <p className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
          Tahap F2a · Pemeriksaan APD Harian
        </p>
        <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="type-large-title">Foto &amp; Checklist APD</h1>
          <StatusLabel status={user.accessStatus} />
        </div>
        <p className="mt-1 type-subhead" style={{ color: "var(--text-secondary)" }}>
          Ambil 2 foto APD sebelum memasuki area operasi pelabuhan.
        </p>
      </div>

      {incompleteAlert || isGateRetake ? (
        <GlassCard
          padding="md"
          role="alert"
          style={{ backgroundColor: "var(--k3-danger-soft)" }}
        >
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--k3-danger)" }} />
            <div className="space-y-2">
              <p className="type-subhead font-bold" style={{ color: "var(--k3-danger)" }}>
                {isGateRetake
                  ? "Petugas Gate Meminta Foto Ulang APD"
                  : "APD Tidak Lengkap / Foto Kurang Jelas"}
              </p>
              <p className="type-footnote leading-relaxed" style={{ color: "var(--text-primary)" }}>
                {isGateRetake
                  ? "Pastikan helm, rompi reflektif, dan sepatu safety terlihat jelas lalu ambil foto ulang."
                  : incompleteAlert}
              </p>
              <AppleButton variant="danger" size="sm" onClick={handleResetForRetake}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Foto ulang</span>
              </AppleButton>
            </div>
          </div>
        </GlassCard>
      ) : null}

      <GlassCard className="space-y-5">
        <CameraCapture
          label="1. Foto Selfie Setengah Badan"
          hint="Wajah, helm safety, dan rompi reflektif harus terlihat jelas."
          facingMode="user"
          guide="selfie"
          value={selfieDataUrl}
          onCapture={(url, meta) => {
            setSelfieDataUrl(url);
            setSelfieSimulated(Boolean(meta?.simulated));
            setIncompleteAlert(null);
          }}
          onClear={() => {
            setSelfieDataUrl(null);
            setSelfieSimulated(false);
          }}
          simulationLabel="F2a Selfie + Helm + Rompi"
          disabled={ppeMutation.isPending}
        />

        <CameraCapture
          label="2. Foto Sepatu Safety"
          hint="Arahkan kamera ke sepatu safety yang sedang dipakai."
          facingMode="environment"
          guide="boots"
          value={bootsDataUrl}
          onCapture={(url, meta) => {
            setBootsDataUrl(url);
            setBootsSimulated(Boolean(meta?.simulated));
            setIncompleteAlert(null);
          }}
          onClear={() => {
            setBootsDataUrl(null);
            setBootsSimulated(false);
          }}
          simulationLabel="F2a Sepatu Safety"
          disabled={ppeMutation.isPending}
        />
      </GlassCard>

      <div>
        <SectionHeader className="flex items-center gap-1.5">
          <HardHat className="h-3.5 w-3.5" style={{ color: "var(--tint-primary)" }} />
          <span>Checklist APD Wajib</span>
        </SectionHeader>
        <GlassCard inset>
          {[
            { id: "helm", label: "Helm Safety terpasang & tali dagu terkunci", checked: helmetChecked, set: setHelmetChecked },
            { id: "rompi", label: "Rompi Reflektif (high-visibility) terpasang rapi", checked: vestChecked, set: setVestChecked },
            { id: "sepatu", label: "Sepatu Safety (pelindung jari baja) terpasang", checked: bootsChecked, set: setBootsChecked },
          ].map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-3 px-4 py-3 type-subhead cursor-pointer"
            >
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.set(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded accent-[var(--tint-primary)]"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </GlassCard>
      </div>

      <GlassCard className="space-y-3">
        <label
          className="flex items-start gap-2.5 rounded-xl px-3.5 py-3 type-footnote leading-relaxed cursor-pointer"
          style={{ backgroundColor: "var(--k3-warn-soft)" }}
        >
          <input
            type="checkbox"
            checked={declarationAccepted}
            onChange={(e) => setDeclarationAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-[var(--tint-primary)]"
          />
          <span style={{ color: "var(--text-primary)" }}>
            Saya menyatakan memakai APD lengkap sesuai standar K3. Ketidaksesuaian APD di area kerja
            dapat dikenakan pengurangan <strong>−10 poin</strong> dan pembekuan akses.
          </span>
        </label>

        {ppeMutation.isError && !blockedError ? (
          <p className="type-footnote font-medium" style={{ color: "var(--k3-danger)" }}>
            {ppeMutation.error instanceof ApiError
              ? ppeMutation.error.message
              : "Gagal mengirim pemeriksaan APD."}
          </p>
        ) : null}

        <AppleButton
          variant="primary"
          size="lg"
          fullWidth
          disabled={!canSubmit}
          loading={ppeMutation.isPending}
          onClick={() => ppeMutation.mutate()}
        >
          Kirim Cek APD (F2a)
        </AppleButton>
      </GlassCard>
    </div>
  );
}
