import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, BadgeCheck, IdCard, Search, ShieldAlert } from "lucide-react";
import { CameraCapture } from "../components/CameraCapture";
import {
  ApiError,
  CURRENT_USER_QUERY_KEY,
  IS_DEMO_SIM_ENABLED,
  apiFetch,
  useCurrentUser,
  useSimPreset,
  type PublicUser,
} from "../lib/api";
import { AppleButton, GlassCard, StatusPill } from "../ui/primitives";

interface LookupResponse {
  user: PublicUser;
  company: { id: string; name: string; type: string } | null;
}

interface VerifyResponse {
  verified: boolean;
  escalatedToGate: boolean;
  faceFailCount: number;
  user: PublicUser;
}

/**
 * Screen 1 (F1): MyHSSE ID card lookup, face liveness check, and UU PDP consent.
 */
export function F1RegistrationPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isLoading } = useCurrentUser();
  const { preset } = useSimPreset();

  const [lookupId, setLookupId] = useState("");
  const [lookupData, setLookupData] = useState<LookupResponse | null>(null);
  const [facePhoto, setFacePhoto] = useState<string | null>(null);
  const [uuPdpConsent, setUuPdpConsent] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResponse | null>(null);

  const lookupMutation = useMutation({
    mutationFn: (myhsseId: string) =>
      apiFetch<LookupResponse>("/api/induction/f1/lookup", {
        method: "POST",
        body: JSON.stringify({ myhsseId }),
      }),
    onSuccess: (data) => {
      setLookupData(data);
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (payload: {
      uuPdpConsent: boolean;
      livenessPassed: boolean;
      simOutcome?: "pass" | "fail";
    }) =>
      apiFetch<VerifyResponse>("/api/induction/f1/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      setVerifyResult(data);
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, data.user);
      void queryClient.invalidateQueries({ queryKey: ["induction", "status"] });
      if (data.verified) {
        navigate("/f2a");
      }
    },
  });

  useEffect(() => {
    if (user?.myhsseId && !lookupId) {
      setLookupId(user.myhsseId);
      lookupMutation.mutate(user.myhsseId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.myhsseId]);

  if (isLoading) {
    return (
      <GlassCard>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Memuat profil MyHSSE...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h2 className="apple-display text-lg font-bold">Masuk Diperlukan</h2>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Silakan masuk menggunakan ID MyHSSE Anda terlebih dahulu.
        </p>
        <AppleButton onClick={() => navigate("/login")}>Ke Halaman Masuk</AppleButton>
      </GlassCard>
    );
  }

  const effectiveUser = verifyResult?.user ?? lookupData?.user ?? user;
  const failCount = verifyResult?.faceFailCount ?? effectiveUser.faceFailCount ?? 0;
  const escalated = verifyResult?.escalatedToGate || failCount >= 2;
  const alreadyVerified = Boolean(effectiveUser.faceVerifiedAt) && effectiveUser.accessStatus !== "unverified";

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (lookupId.trim()) {
      lookupMutation.mutate(lookupId.trim());
    }
  };

  const handleVerifySubmit = () => {
    if (!uuPdpConsent || !facePhoto) {
      return;
    }
    const simPassed = preset === "lolos";
    verifyMutation.mutate({
      uuPdpConsent: true,
      livenessPassed: IS_DEMO_SIM_ENABLED ? simPassed : true,
      ...(IS_DEMO_SIM_ENABLED ? { simOutcome: simPassed ? "pass" : "fail" } : {}),
    });
  };

  return (
    <div className="space-y-4">
      <GlassCard padding="md">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--tint-primary)" }}
            >
              Tahap F1 · Registrasi Awal
            </p>
            <h1 className="apple-display mt-0.5 text-xl font-bold">Verifikasi Identitas MyHSSE</h1>
          </div>
          <StatusPill status={effectiveUser.accessStatus} size="sm" />
        </div>

        <form onSubmit={handleLookupSubmit} className="mt-3 flex gap-2">
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="ID MyHSSE"
            aria-label="ID MyHSSE"
            className="flex-1 rounded-xl px-3 py-2 text-sm outline-none"
            style={{
              backgroundColor: "var(--bg-surface-secondary)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          />
          <AppleButton
            type="submit"
            variant="secondary"
            size="sm"
            loading={lookupMutation.isPending}
          >
            <Search className="h-4 w-4" />
            <span>Cek ID</span>
          </AppleButton>
        </form>

        {lookupMutation.isError ? (
          <p className="mt-2 text-xs font-medium" style={{ color: "var(--k3-danger)" }}>
            {lookupMutation.error instanceof ApiError &&
            lookupMutation.error.code === "USER_NOT_FOUND"
              ? "ID MyHSSE tidak ditemukan."
              : "Gagal memeriksa ID MyHSSE."}
          </p>
        ) : null}

        <div
          className="mt-3 rounded-2xl p-3.5"
          style={{
            background: "linear-gradient(135deg, #003c75 0%, #00529b 100%)",
            color: "#ffffff",
          }}
        >
          <div className="flex items-center justify-between text-[0.6875rem] font-semibold tracking-wider opacity-85">
            <span className="flex items-center gap-1.5">
              <IdCard className="h-4 w-4" />
              <span>ID CARD MYHSSE</span>
            </span>
            <span>{effectiveUser.myhsseId}</span>
          </div>
          <p className="apple-display mt-2 text-lg font-bold">{effectiveUser.name}</p>
          <p className="text-xs opacity-90">
            {effectiveUser.workerType} · {lookupData?.company?.name ?? "Pelindo Terminal"}
          </p>
        </div>
      </GlassCard>

      {alreadyVerified ? (
        <GlassCard className="space-y-3">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
            <BadgeCheck className="h-5 w-5" />
            <h2 className="text-base font-bold">Identitas & Liveness Sudah Terverifikasi</h2>
          </div>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            Anda dapat langsung melanjutkan ke pemeriksaan APD harian (F2a).
          </p>
          <AppleButton fullWidth onClick={() => navigate("/f2a")}>
            Lanjut ke Cek APD (F2a)
          </AppleButton>
        </GlassCard>
      ) : null}

      {escalated ? (
        <GlassCard
          padding="md"
          style={{
            borderColor: "var(--k3-danger)",
            backgroundColor: "var(--k3-danger-soft)",
          }}
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--k3-danger)" }} />
            <div className="space-y-2">
              <h2 className="text-sm font-bold" style={{ color: "var(--k3-danger)" }}>
                Eskalasi ke Petugas Gate (2x Gagal Liveness)
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-primary)" }}>
                Verifikasi wajah otomatis gagal {failCount} kali. Silakan temui Petugas Gate dengan
                membawa ID Card MyHSSE untuk verifikasi manual sebelum melanjutkan.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <AppleButton variant="secondary" size="sm" onClick={() => navigate("/f2a")}>
                  Cek Status Gate (F2a)
                </AppleButton>
              </div>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {!alreadyVerified && !escalated ? (
        <GlassCard className="space-y-4">
          <div>
            <h2 className="apple-display text-base font-bold">Uji Liveness Wajah</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Ikuti instruksi di depan kamera: <strong>kedip, lalu toleh</strong> perlahan.
            </p>
          </div>

          <CameraCapture
            label="Kamera Liveness Wajah"
            hint="Instruksi: kedip, lalu toleh"
            facingMode="user"
            value={facePhoto}
            onCapture={setFacePhoto}
            onClear={() => setFacePhoto(null)}
            simulationLabel="F1 Liveness Wajah"
            disabled={verifyMutation.isPending}
          />

          {verifyResult && !verifyResult.verified ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs"
              style={{
                backgroundColor: "var(--k3-warn-soft)",
                color: "var(--k3-warn)",
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Verifikasi liveness belum berhasil ({verifyResult.faceFailCount}/2). Pastikan wajah
                terlihat jelas, lalu foto ulang dan coba lagi.
              </span>
            </div>
          ) : null}

          <label className="flex items-start gap-2.5 text-xs leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={uuPdpConsent}
              onChange={(e) => setUuPdpConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[var(--tint-primary)]"
            />
            <span style={{ color: "var(--text-secondary)" }}>
              Saya menyetujui pemrosesan foto wajah dan data kepatuhan APD untuk keselamatan kerja
              sesuai ketentuan <strong>UU PDP (Pelindungan Data Pribadi)</strong>.
            </span>
          </label>

          {verifyMutation.isError ? (
            <p className="text-xs font-medium" style={{ color: "var(--k3-danger)" }}>
              {verifyMutation.error instanceof ApiError
                ? verifyMutation.error.message
                : "Gagal mengirim verifikasi F1."}
            </p>
          ) : null}

          <AppleButton
            variant="primary"
            size="lg"
            fullWidth
            disabled={!facePhoto || !uuPdpConsent}
            loading={verifyMutation.isPending}
            onClick={handleVerifySubmit}
          >
            Verifikasi Identitas & Lanjut ke F2a
          </AppleButton>
        </GlassCard>
      ) : null}
    </div>
  );
}
