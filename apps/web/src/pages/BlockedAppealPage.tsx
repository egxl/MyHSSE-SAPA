import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SanctionLevel, SanctionSeverity } from "@sapa/shared";
import { Clock, ShieldAlert } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { CameraCapture } from "../components/CameraCapture";
import { ApiError, apiFetch, useCurrentUser, useMySanctions, useSubmitAppeal, useZones, type MySanction, type SanctionAppeal } from "../lib/api";
import { AppleButton, GlassCard, StatusPill } from "../ui/primitives";
import { formatK3Time, reportCategoryLabel } from "./InfoK3Page";

const DAY_MS = 24 * 60 * 60 * 1_000;
const MAX_PHOTO_BYTES = 50 * 1_024;
const levelLabel: Record<SanctionLevel, string> = {
  "1_warning": "Teguran",
  "2_coaching": "Pembinaan HSSE",
  "3_temp_block": "Blokir sementara",
};
const severityLabel: Record<SanctionSeverity, string> = { light: "ringan", medium: "sedang", heavy: "berat" };
const fieldClass = "block w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]";

function filingDeadline({ report, blockedUntil, blockDays }: MySanction) {
  const issuedAt = report.validatedAt ? Date.parse(report.validatedAt) : NaN;
  if (Number.isFinite(issuedAt)) return issuedAt + 3 * DAY_MS;

  const blockEnd = blockedUntil ? Date.parse(blockedUntil) : NaN;
  return Number.isFinite(blockEnd) && blockDays !== null ? blockEnd + (3 - blockDays) * DAY_MS : null;
}

function Countdown({ deadline, now, label }: { deadline: number; now: number; label: string }) {
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1_000));
  const hours = Math.floor(remaining / 3_600);
  const minutes = Math.floor((remaining % 3_600) / 60);
  const seconds = remaining % 60;
  const formatted = `${hours} jam ${minutes} menit ${seconds} detik`;
  const iso = new Date(deadline).toISOString();

  return (
    <div className="rounded-xl bg-[var(--k3-warn-soft)] px-3 py-2">
      <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-[var(--k3-warn)]">
        <Clock aria-hidden="true" className="h-4 w-4" /> {label}
        <span role="timer" className="tabular-nums">{formatted}</span>
      </p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        Tenggat <time dateTime={iso}>{formatK3Time(iso)}</time>
      </p>
    </div>
  );
}

function appealStatus(appeal: SanctionAppeal) {
  const decision = appeal.hsseDecision === "escalated" ? appeal.scDecision : appeal.hsseDecision;
  if (decision === "accepted") return "Banding diterima.";
  if (decision === "rejected") return "Banding ditolak.";
  if (appeal.isOverdue) return "Tenggat terlewati. Banding menunggu keputusan Safety Committee CSMS.";
  if (appeal.hsseDecision === "escalated") return "Banding diteruskan ke Safety Committee CSMS.";
  return "Banding diajukan dan sedang ditinjau HSSE.";
}

function appealError(error: Error) {
  if (error instanceof ApiError) {
    if (error.code === "INVALID_PHOTO") return "Foto bukti tidak dapat digunakan. Ambil ulang atau hapus foto.";
    if (error.code === "APPEAL_ALREADY_FILED") return "Banding sudah diajukan untuk sanksi ini.";
    if (error.code === "SANCTION_NOT_ACTIVE") return "Status sanksi sudah berubah. Periksa status terbaru.";
  }
  return "Banding gagal dikirim. Periksa koneksi dan coba lagi.";
}

function AppealForm({ sanctionId, deadline, now }: { sanctionId: string; deadline: number | null; now: number }) {
  const [reason, setReason] = useState("");
  const [witnessNote, setWitnessNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const submit = useSubmitAppeal();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim() || photoError || submit.isPending || (deadline !== null && Date.now() >= deadline)) return;
    submit.mutate({
      sanctionId,
      payload: { reason: reason.trim(), evidencePhotoDataUrl: photo, witnessNote: witnessNote.trim() || null },
    });
  }

  function removePhoto() {
    setPhoto(null);
    setShowCamera(false);
    setPhotoError(false);
  }

  if (submit.data) return <p role="status" className="text-sm font-semibold text-[var(--k3-safe)]">Banding berhasil diajukan.</p>;
  const expired = deadline !== null && now >= deadline;
  if (expired && !submit.isPending) {
    return <p className="text-sm font-semibold text-[var(--k3-warn)]">Batas pengajuan banding 3×24 jam telah lewat.</p>;
  }

  return (
    <form className="space-y-3" onSubmit={handleSubmit}>
      <fieldset disabled={submit.isPending} className="space-y-3">
        <label className="block space-y-1 text-sm font-semibold">
          Alasan banding
          <textarea required value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className={fieldClass} />
        </label>
        <label className="block space-y-1 text-sm font-semibold">
          Catatan saksi (opsional)
          <textarea value={witnessNote} onChange={(event) => setWitnessNote(event.target.value)} rows={2} className={fieldClass} />
        </label>
        {showCamera ? (
          <div className="space-y-2">
            <CameraCapture
              label="Foto bukti (opsional)"
              hint="Foto JPEG atau WebP, maksimum 50 KB"
              facingMode="environment"
              value={photo}
              disabled={submit.isPending}
              onCapture={(dataUrl) => {
                const isValid = dataUrl.length <= MAX_PHOTO_BYTES && /^data:image\/(jpeg|webp);base64,/.test(dataUrl);
                setPhoto(isValid ? dataUrl : null);
                setPhotoError(!isValid);
              }}
              onClear={() => setPhoto(null)}
            />
            {photoError && <p role="alert" className="text-sm text-[var(--k3-danger)]">Foto belum memenuhi batas 50 KB. Ambil ulang atau hapus foto.</p>}
            <AppleButton variant="ghost" size="sm" onClick={removePhoto}>{photo ? "Hapus foto" : "Tutup kamera"}</AppleButton>
          </div>
        ) : (
          <AppleButton variant="secondary" size="sm" onClick={() => setShowCamera(true)}>Lampirkan foto (opsional)</AppleButton>
        )}
      </fieldset>
      <p className="text-xs text-[var(--text-secondary)]">
        HSSE meninjau banding dalam 3×24 jam. Jika tenggat terlewati, banding diteruskan ke Safety Committee CSMS.
      </p>
      {submit.isError && <p role="alert" className="text-sm text-[var(--k3-danger)]">{appealError(submit.error)}</p>}
      {submit.isPaused && <p role="status" className="text-sm text-[var(--text-secondary)]">Menunggu koneksi untuk mengirim banding…</p>}
      <AppleButton type="submit" fullWidth loading={submit.isPending} disabled={!reason.trim() || photoError || expired}>
        Ajukan banding
      </AppleButton>
    </form>
  );
}

function SanctionCard({ sanction, now, zoneName }: { sanction: MySanction; now: number; zoneName?: string }) {
  const { appeal, report } = sanction;
  const deadline = filingDeadline(sanction);
  const reviewDeadline = appeal ? Date.parse(appeal.deadlineAt) : NaN;
  const reviewPending = appeal?.hsseDecision === "pending" || (appeal?.hsseDecision === "escalated" && appeal.scDecision === "pending");

  return (
    <GlassCard className="space-y-3">
      <div>
        <h2 className="text-lg font-bold">{levelLabel[sanction.level]} · Pelanggaran {severityLabel[sanction.severity]}</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {reportCategoryLabel(report.category)}{zoneName && ` · ${zoneName}`}
          {" · "}<time dateTime={report.incidentTime}>{formatK3Time(report.incidentTime)}</time>
        </p>
      </div>
      <p className="break-words text-sm">{report.description}</p>
      {sanction.blockDays !== null && (sanction.status === "active" || sanction.status === "appealed") && (
        <p className="text-sm">
          Durasi blokir {sanction.blockDays} hari{sanction.blockedUntil && (
            <> · hingga <time dateTime={sanction.blockedUntil}>{formatK3Time(sanction.blockedUntil)}</time></>
          )}
        </p>
      )}

      {appeal ? (
        <>
          <p className="text-sm font-semibold" role="status">{appealStatus(appeal)}</p>
          {reviewPending && Number.isFinite(reviewDeadline) && (
            <Countdown deadline={reviewDeadline} now={now} label="Peninjauan banding (3×24 jam)" />
          )}
          {appeal.decidedAt && <p className="text-xs text-[var(--text-secondary)]">
            Diputuskan <time dateTime={appeal.decidedAt}>{formatK3Time(appeal.decidedAt)}</time>
          </p>}
        </>
      ) : sanction.status === "active" && (
        <>
          {deadline !== null && <Countdown deadline={deadline} now={now} label="Batas pengajuan banding (3×24 jam)" />}
          <AppealForm sanctionId={sanction.id} deadline={deadline} now={now} />
        </>
      )}
    </GlassCard>
  );
}

interface CoachingModule {
  id: string;
  title: string;
  videoUrl: string;
  quiz: { id: string; question: string; options: string[]; correctIndex: number; explanation?: string }[];
}

function CoachingModules() {
  const modules = useQuery({
    queryKey: ["induction", "status", "coaching"],
    queryFn: async () => (await apiFetch<{ activeModules: CoachingModule[] }>("/api/induction/status")).activeModules,
    staleTime: 30_000,
  });

  return (
    <section id="modul-pembinaan" tabIndex={-1} className="scroll-mt-18">
      <GlassCard className="space-y-3">
        <h2 className="text-lg font-bold">Modul pembinaan</h2>
        {modules.isPending && <p role="status" className="text-sm">Memuat modul pembinaan…</p>}
        {modules.isError && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p role="alert">Modul pembinaan gagal dimuat.</p>
            <AppleButton size="sm" variant="secondary" onClick={() => void modules.refetch()}>Coba lagi</AppleButton>
          </div>
        )}
        {modules.data?.length === 0 && <p className="text-sm text-[var(--text-secondary)]">Belum ada modul pembinaan aktif.</p>}
        {modules.data?.map((module) => (
          <details key={module.id} className="space-y-3 rounded-xl border border-[var(--border-subtle)] p-3 text-sm">
            <summary className="cursor-pointer font-semibold">{module.title}</summary>
            {module.videoUrl && <video controls preload="none" src={module.videoUrl} aria-label={module.title} className="w-full rounded-lg" />}
            <ul className="space-y-2">
              {module.quiz.map((item) => (
                <li key={item.id}>
                  <p className="font-semibold">{item.question}</p>
                  <p className="text-[var(--text-secondary)]">{item.explanation || item.options[item.correctIndex]}</p>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </GlassCard>
    </section>
  );
}

export function BlockedAppealPage() {
  const { user, isPending } = useCurrentUser();
  const sanctions = useMySanctions(user?.id);
  const { data: zones } = useZones(Boolean(user));
  const [now, setNow] = useState(Date.now);
  const { hash } = useLocation();
  const showCoaching = Boolean(user && hash === "#modul-pembinaan");
  const isBlocked = user?.accessStatus === "blocked";
  const shownSanctions = sanctions.data?.sanctions
    .filter((sanction) => sanction.status === "active" || sanction.status === "appealed" || sanction.appeal)
    .sort((a, b) => Number(b.level === "3_temp_block") - Number(a.level === "3_temp_block"));

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!showCoaching) return;
    const section = document.getElementById("modul-pembinaan");
    section?.focus();
    section?.scrollIntoView?.();
  }, [showCoaching]);

  return (
    <div className="space-y-4">
      <h1 className="apple-display text-2xl font-bold">Blokir &amp; banding</h1>
      {isBlocked && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--k3-danger-soft)] p-3 text-[var(--k3-danger)]">
          <p className="flex items-center gap-2 font-bold"><ShieldAlert aria-hidden="true" className="h-5 w-5" /> Akses diblokir sementara</p>
          <StatusPill status="blocked" />
        </div>
      )}
      {isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat akun…</p>}
      {!isPending && !user && <Link to="/login" className="text-sm font-semibold text-[var(--tint-primary)] underline">Masuk untuk melihat sanksi</Link>}
      {user && sanctions.isPending && <p role="status" className="text-sm text-[var(--text-secondary)]">Memuat sanksi…</p>}
      {user && sanctions.isError && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="alert">Sanksi gagal diperbarui.</p>
          <AppleButton size="sm" variant="secondary" loading={sanctions.isFetching} onClick={() => void sanctions.refetch()}>Coba lagi</AppleButton>
        </GlassCard>
      )}
      {shownSanctions?.length === 0 && (
        <GlassCard className="text-sm text-[var(--text-secondary)]">
          {isBlocked ? "Rincian sanksi belum tersedia. Hubungi Tim HSSE untuk mengetahui status akses Anda." : "Tidak ada sanksi aktif atau banding."}
        </GlassCard>
      )}
      {shownSanctions?.map((sanction) => (
        <SanctionCard
          key={sanction.id}
          sanction={sanction}
          now={now}
          zoneName={zones?.find((zone) => zone.id === sanction.report.zoneId)?.name}
        />
      ))}
      {user && (
        <Link
          to="#modul-pembinaan"
          className="apple-pressable flex min-h-11 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-secondary)] px-4 py-2 text-center text-sm font-semibold text-[var(--tint-primary)]"
        >
          Ikuti modul pembinaan dulu
        </Link>
      )}
      {showCoaching && <CoachingModules />}
      {user && !isBlocked && <Link to="/worker" className="text-sm font-semibold text-[var(--tint-primary)] underline">Kembali ke Beranda</Link>}
    </div>
  );
}
