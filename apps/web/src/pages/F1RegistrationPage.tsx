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
import { AppleButton, FIELD_CLASS, GlassCard, StatusLabel } from "../ui/primitives";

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
  const [facePhotoSimulated, setFacePhotoSimulated] = useState(false);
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
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
          Memuat profil MyHSSE...
        </p>
      </GlassCard>
    );
  }

  if (!user) {
    return (
      <GlassCard className="space-y-3">
        <h2 className="type-title-3">Masuk Diperlukan</h2>
        <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
    const simPassed = facePhotoSimulated || preset === "lolos";
    verifyMutation.mutate({
      uuPdpConsent: true,
      livenessPassed: IS_DEMO_SIM_ENABLED ? simPassed : true,
      ...(IS_DEMO_SIM_ENABLED ? { simOutcome: simPassed ? "pass" : "fail" } : {}),
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="type-footnote font-semibold" style={{ color: "var(--tint-primary)" }}>
          Tahap F1 · Registrasi Awal
        </p>
        <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="type-large-title">Verifikasi MyHSSE</h1>
          <StatusLabel status={effectiveUser.accessStatus} />
        </div>
      </div>

      <GlassCard padding="md" className="space-y-3">
        <form onSubmit={handleLookupSubmit} className="flex gap-2">
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="ID MyHSSE"
            aria-label="ID MyHSSE"
            className={`${FIELD_CLASS} flex-1`}
          />
          <AppleButton
            type="submit"
            variant="secondary"
            size="md"
            loading={lookupMutation.isPending}
          >
            <Search className="h-4 w-4" />
            <span>Cek ID</span>
          </AppleButton>
        </form>

        {lookupMutation.isError ? (
          <p className="type-footnote font-medium" style={{ color: "var(--k3-danger)" }}>
            {lookupMutation.error instanceof ApiError &&
            lookupMutation.error.code === "USER_NOT_FOUND"
              ? "ID MyHSSE tidak ditemukan."
              : "Gagal memeriksa ID MyHSSE."}
          </p>
        ) : null}

        <div
          className="rounded-2xl p-4"
          style={{
            backgroundColor: "var(--tint-primary)",
            color: "var(--text-on-tint)",
          }}
        >
          <div className="flex items-center justify-between type-caption font-semibold opacity-85">
            <span className="flex items-center gap-1.5">
              <IdCard className="h-4 w-4" />
              <span>ID MyHSSE</span>
            </span>
            <span className="apple-tabular">{effectiveUser.myhsseId}</span>
          </div>
          <p className="type-title-3 mt-2">{effectiveUser.name}</p>
          <p className="type-footnote opacity-90">
            {effectiveUser.workerType} · {lookupData?.company?.name ?? "Pelindo Terminal"}
          </p>
        </div>
      </GlassCard>

      {alreadyVerified ? (
        <GlassCard className="space-y-3">
          <div className="flex items-center gap-2" style={{ color: "var(--k3-safe)" }}>
            <BadgeCheck className="h-5 w-5" />
            <h2 className="type-headline">Identitas &amp; Liveness Sudah Terverifikasi</h2>
          </div>
          <p className="type-subhead" style={{ color: "var(--text-secondary)" }}>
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
          style={{ backgroundColor: "var(--k3-danger-soft)" }}
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--k3-danger)" }} />
            <div className="space-y-1.5">
              <h2 className="type-subhead font-bold" style={{ color: "var(--k3-danger)" }}>
                Eskalasi ke Petugas Gate (2x Gagal Liveness)
              </h2>
              <p className="type-footnote leading-relaxed" style={{ color: "var(--text-primary)" }}>
                Verifikasi wajah otomatis gagal {failCount} kali. Silakan menuju pos Petugas Gate
                dengan membawa ID Card MyHSSE Anda untuk verifikasi identitas manual sebelum dapat
                melanjutkan ke pemeriksaan APD.
              </p>
            </div>
          </div>
        </GlassCard>
      ) : null}

      {!alreadyVerified && !escalated ? (
        <GlassCard className="space-y-4">
          <div>
            <h2 className="type-headline">Uji Liveness Wajah</h2>
            <p className="mt-0.5 type-footnote" style={{ color: "var(--text-secondary)" }}>
              Ikuti instruksi di depan kamera: <strong>kedip, lalu toleh</strong> perlahan.
            </p>
          </div>

          <CameraCapture
            label="Kamera Liveness Wajah"
            hint="Instruksi: kedip, lalu toleh"
            facingMode="user"
            value={facePhoto}
            onCapture={(url, meta) => {
              setFacePhoto(url);
              setFacePhotoSimulated(Boolean(meta?.simulated));
            }}
            onClear={() => {
              setFacePhoto(null);
              setFacePhotoSimulated(false);
            }}
            simulationLabel="F1 Liveness Wajah"
            disabled={verifyMutation.isPending}
          />

          {verifyResult && !verifyResult.verified ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl px-3 py-2.5 type-footnote"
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

          <label className="flex items-start gap-2.5 type-footnote leading-relaxed cursor-pointer">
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
            <p className="type-footnote font-medium" style={{ color: "var(--k3-danger)" }}>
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
            Verifikasi Identitas &amp; Lanjut ke F2a
          </AppleButton>
        </GlassCard>
      ) : null}
    </div>
  );
}
