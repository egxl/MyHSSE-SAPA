import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ImageOff, Scale } from "lucide-react";
import { isAppealSlaExpired, type AppealDecision, type SanctionLevel } from "@sapa/shared";
import {
  ApiError,
  DASHBOARD_POLL_MS,
  useApproveDashboardInductionModule,
  useDashboardAppealPhoto,
  useDashboardAppeals,
  useDecideDashboardAppeal,
  usePointsLeaderboard,
  type DashboardAppeal,
  type DashboardInductionModule,
  type DashboardOverviewResponse,
} from "../lib/api";
import { formatK3Time, reportCategoryLabel } from "../pages/InfoK3Page";
import { AppleButton, EmptyState, GlassCard, PhotoLightbox, TierLabel } from "../ui/primitives";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const companyTypes = { PBM: "PBM", vendor: "Vendor", koperasi_tkbm: "Koperasi TKBM", angkutan: "Angkutan" };
const sanctionLabels: Record<SanctionLevel, string> = {
  "1_warning": "Teguran",
  "2_coaching": "Pembinaan HSSE",
  "3_temp_block": "Blokir sementara",
};
const decisionLabels: Record<AppealDecision, string> = {
  accepted: "Terima",
  rejected: "Tolak",
  escalated: "Teruskan ke Safety Committee",
};
const decisionFeedback: Record<AppealDecision, string> = {
  accepted: "Banding diterima.",
  rejected: "Banding ditolak.",
  escalated: "Banding diteruskan ke Safety Committee.",
};
const pendingAppeal = (appeal: DashboardAppeal) => appeal.hsseDecision === "pending" ||
  (appeal.hsseDecision === "escalated" && appeal.scDecision === "pending");

/** "Andi Wijaya · MH-27-06219 · HP/headset di zona alat · Blok C3", falling back to IDs if a join is missing. */
function appealSubtitle(appeal: DashboardAppeal): string {
  const who = appeal.worker?.name
    ? `${appeal.worker.name}${appeal.worker.myhsseId ? ` · ${appeal.worker.myhsseId}` : ""}`
    : `Pekerja ${appeal.userId}`;
  const what = appeal.report?.category ? reportCategoryLabel(appeal.report.category) : `Laporan ${appeal.sanction.reportId}`;
  return [who, what, appeal.report?.zoneName].filter(Boolean).join(" · ");
}

export function DashboardCsmsLeaderboard({ coachingThreshold }: { coachingThreshold?: number }) {
  const leaderboard = usePointsLeaderboard(true, DASHBOARD_POLL_MS);
  const companies = leaderboard.data?.companies;

  return (
    <section aria-labelledby="dashboard-csms-title">
      <GlassCard padding="lg" className="space-y-3">
        <h2 id="dashboard-csms-title" className="type-title-3">Leaderboard perusahaan CSMS</h2>
        {coachingThreshold !== undefined && (
          <p className="type-subhead text-[var(--text-secondary)]">Induksi di bawah {number.format(coachingThreshold)}% ditandai untuk pembinaan CSMS.</p>
        )}
        {leaderboard.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Peringkat perusahaan gagal diperbarui.</p>}
        {companies && companies.length > 0 ? (
          <div tabIndex={0} role="region" aria-label="Peringkat perusahaan CSMS" className="overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
            <table className="w-full border-collapse text-left type-subhead [&_td]:px-2 [&_td]:py-2.5 [&_th]:px-2 [&_th]:py-2">
              <thead className="type-footnote text-[var(--text-secondary)]">
                <tr>
                  <th scope="col">#</th><th scope="col">Perusahaan</th><th scope="col">Jenis</th><th scope="col">Pekerja</th>
                  <th scope="col">Induksi</th><th scope="col">Laporan valid</th><th scope="col">Rata-rata poin 90 hari</th><th scope="col">Tier</th>
                </tr>
              </thead>
              <tbody className="apple-tabular">
                {companies.map((company, index) => (
                  <tr key={company.companyId} className="border-t-[0.5px] border-[var(--separator)]">
                    <td>{index + 1}</td>
                    <th scope="row" className="font-semibold">{company.name}</th>
                    <td>{companyTypes[company.type]}</td>
                    <td>{number.format(company.workerCount)}</td>
                    <td>
                      {company.needsCsmsCoaching ? (
                        <span className="type-footnote font-semibold text-[var(--k3-danger)]">
                          {number.format(company.inductionPct)}% · Pembinaan CSMS
                        </span>
                      ) : `${number.format(company.inductionPct)}%`}
                    </td>
                    <td>{number.format(company.validReportsCount)}</td>
                    <td>{number.format(company.avgPoints90d)}</td>
                    <td><TierLabel tier={company.tier} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="type-subhead text-[var(--text-secondary)]">{leaderboard.isPending ? "Memuat peringkat…" : "Belum ada peringkat perusahaan."}</p>
        )}
      </GlassCard>
    </section>
  );
}

function AppealPhoto({ appealId, reviewerId }: { appealId: string; reviewerId: string }) {
  const photo = useDashboardAppealPhoto(reviewerId, appealId);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (photo.isPending) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-xl bg-[var(--fill)]">
        <p role="status" className="type-footnote text-[var(--text-secondary)]">Memuat foto bukti…</p>
      </div>
    );
  }
  if (photo.isError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="type-subhead text-[var(--k3-danger)]">Foto bukti gagal dimuat.</p>
        <AppleButton variant="secondary" size="sm" loading={photo.isFetching} onClick={() => void photo.refetch()}>Coba lagi</AppleButton>
      </div>
    );
  }
  if (!photo.data?.evidencePhotoRef) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--fill)]">
        <ImageOff aria-hidden="true" className="h-6 w-6 text-[var(--text-tertiary)]" />
        <span className="type-footnote text-[var(--text-secondary)]">Foto tidak tersedia</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setLightboxOpen(true)}
        className="block w-full aspect-[4/3] overflow-hidden rounded-xl bg-black cursor-zoom-in"
        aria-label="Perbesar foto bukti banding"
      >
        <img
          src={photo.data.evidencePhotoRef}
          alt="Foto bukti banding"
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain"
        />
      </button>
      <PhotoLightbox
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        src={photo.data.evidencePhotoRef}
        alt="Foto bukti banding"
        caption={`Bukti banding ${appealId}`}
      />
    </>
  );
}

function AppealPhotoDialog({ appealId, reviewerId }: { appealId: string; reviewerId: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild><AppleButton variant="secondary" size="sm">Lihat foto bukti</AppleButton></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-3 overflow-auto rounded-2xl p-4 sm:p-5"
          style={{ backgroundColor: "var(--bg-elevated)" }}
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="type-title-3">Foto bukti banding</Dialog.Title>
            <Dialog.Close asChild><AppleButton variant="secondary" size="sm">Tutup</AppleButton></Dialog.Close>
          </div>
          {open && <AppealPhoto appealId={appealId} reviewerId={reviewerId} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function appealDecisionError(error: Error) {
  if (error instanceof ApiError) {
    if (error.code === "SLA_EXPIRED_ESCALATED") return "Tenggat terlewati. Banding diteruskan ke Safety Committee.";
    if (error.code === "ALREADY_DECIDED") return "Status banding sudah berubah. Periksa antrean terbaru.";
  }
  return "Keputusan banding gagal disimpan. Coba lagi.";
}

function AppealQueue({ reviewerId, isHsse }: { reviewerId: string; isHsse: boolean }) {
  const queue = useDashboardAppeals(reviewerId);
  const decide = useDecideDashboardAppeal();
  const appeals = queue.data?.appeals.filter(pendingAppeal) ?? [];
  const hasAppeals = appeals.length > 0;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!hasAppeals) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, [hasAppeals]);

  return (
    <>
      {queue.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Antrean banding gagal diperbarui.</p>}
      {decide.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">{appealDecisionError(decide.error)}</p>}
      {decide.isSuccess && <p role="status" className="type-subhead text-[var(--k3-safe)]">{decisionFeedback[decide.data.decision]}</p>}
      {!hasAppeals && !queue.isError && (
        queue.isPending
          ? <p className="type-subhead text-[var(--text-secondary)]">Memuat antrean banding…</p>
          : <EmptyState icon={Scale} tone="safe" title="Tidak ada banding terbuka" description="Banding baru dari pekerja yang disanksi akan muncul di sini." />
      )}
      <ul className="space-y-3">
        {appeals.map((appeal) => {
          const isEscalated = appeal.hsseDecision === "escalated";
          const remaining = Math.max(0, Math.ceil((Date.parse(appeal.deadlineAt) - now.getTime()) / 1_000));
          const overdue = appeal.isOverdue || isAppealSlaExpired(appeal.deadlineAt, now);
          const timeLeft = `${Math.floor(remaining / 3_600)} jam ${Math.floor(remaining / 60) % 60} menit ${remaining % 60} detik`;
          const actions: AppealDecision[] = [];
          if (isHsse && !isEscalated && !overdue) actions.push("accepted", "rejected", "escalated");
          if (!isHsse && isEscalated) actions.push("accepted", "rejected");

          return (
            <li key={appeal.id} className="space-y-3 rounded-xl bg-[var(--fill)] p-3.5 type-subhead [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="type-headline">{sanctionLabels[appeal.sanction.level]}{appeal.sanction.blockDays !== null ? ` · ${appeal.sanction.blockDays} hari` : ""}</h3>
                  <p className="type-footnote text-[var(--text-secondary)]">{appealSubtitle(appeal)}</p>
                </div>
                <span className={`type-footnote font-semibold ${overdue ? "text-[var(--k3-danger)]" : "text-[var(--k3-warn)]"}`}>
                  {overdue ? "Tenggat terlewati" : <span role="timer" className="apple-tabular">Sisa {timeLeft}</span>}
                </span>
              </div>
              <p className="whitespace-pre-wrap"><strong>Alasan banding:</strong> {appeal.reason}</p>
              {appeal.witnessNote && <p className="whitespace-pre-wrap"><strong>Catatan saksi:</strong> {appeal.witnessNote}</p>}
              <p className="type-footnote text-[var(--text-secondary)]">
                {isEscalated ? "Menunggu Safety Committee" : "Menunggu HSSE"} · Tenggat <time dateTime={appeal.deadlineAt}>{formatK3Time(appeal.deadlineAt)}</time>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {appeal.hasEvidencePhoto && <AppealPhotoDialog appealId={appeal.id} reviewerId={reviewerId} />}
                {actions.map((decision) => (
                  <AppleButton
                    key={decision}
                    size="sm"
                    variant={decision === "accepted" ? "primary" : "secondary"}
                    disabled={decide.isPending}
                    loading={decide.isPending && decide.variables?.id === appeal.id && decide.variables.decision === decision}
                    onClick={() => decide.mutate({ id: appeal.id, decision })}
                  >
                    {decisionLabels[decision]}
                  </AppleButton>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function DashboardAppealsPanel({ reviewerId, isHsse }: { reviewerId?: string; isHsse: boolean }) {
  return (
    <section aria-labelledby="dashboard-appeals-title">
      <GlassCard padding="lg" className="space-y-3">
        <h2 id="dashboard-appeals-title" className="type-title-3">Antrean banding 3×24 jam</h2>
        {reviewerId ? <AppealQueue key={reviewerId} reviewerId={reviewerId} isHsse={isHsse} /> : (
          <p className="type-subhead text-[var(--text-secondary)]">Antrean ditinjau oleh HSSE dan Safety Committee.</p>
        )}
      </GlassCard>
    </section>
  );
}

const jakartaDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const jakartaDateKey = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Jakarta" });

function ModuleQuizPreview({ quizJson }: { quizJson: string }) {
  let questions: unknown;
  try {
    questions = JSON.parse(quizJson);
  } catch {
    return <p className="type-subhead text-[var(--text-secondary)]">Pratinjau kuis tidak tersedia.</p>;
  }

  const prompts = Array.isArray(questions) ? questions.flatMap((item) =>
    typeof item?.question === "string" ? [item.question as string] : [],
  ) : [];
  if (prompts.length === 0) return <p className="type-subhead text-[var(--text-secondary)]">Belum ada pertanyaan kuis.</p>;

  return (
    <details className="type-subhead">
      <summary className="cursor-pointer rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">Pratinjau kuis ({prompts.length} soal)</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        {prompts.map((prompt, index) => <li key={index}>{prompt}</li>)}
      </ol>
    </details>
  );
}

function inductionHandoffLink({ title }: DashboardInductionModule) {
  const url = new URL("/dashboard#dashboard-induction-title", window.location.origin);
  const subject = encodeURIComponent(`Persetujuan induksi K3 · ${title}`);
  const body = encodeURIComponent(`Mohon tinjau dan setujui modul “${title}” di Dashboard K3.\r\n\r\n${url.href}`);
  return `mailto:?subject=${subject}&body=${body}`;
}

export function DashboardInductionEditor({ drafts, isHsse }: {
  drafts?: DashboardOverviewResponse["inductionDrafts"];
  isHsse: boolean;
}) {
  const approve = useApproveDashboardInductionModule();
  const tomorrow = jakartaDateKey.format(Date.now() + 24 * 60 * 60 * 1_000);
  const modules = drafts?.modules.filter((module) => module.status === "draft" || (
    module.status === "approved" && (!module.scheduledForDate || module.scheduledForDate >= tomorrow)
  ));
  const suggestion = drafts?.clusterSuggestion;

  return (
    <section aria-labelledby="dashboard-induction-title">
      <GlassCard padding="lg" className="space-y-3">
        <h2 id="dashboard-induction-title" className="type-title-3 scroll-mt-28">Editor induksi besok</h2>
        {suggestion ? (
          <p className="type-subhead">
            <strong>Usulan kluster:</strong> {suggestion.zoneName} · {suggestion.reportCount} laporan tervalidasi dalam 7 hari · {reportCategoryLabel(suggestion.category)}
          </p>
        ) : drafts && <p className="type-subhead text-[var(--text-secondary)]">Belum ada kluster laporan tervalidasi dalam 7 hari.</p>}
        {approve.isSuccess && <p role="status" className="type-subhead text-[var(--k3-safe)]">Modul disetujui.</p>}
        {approve.isError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Modul gagal disetujui. Coba lagi.</p>}
        {modules && modules.length > 0 ? (
          <ul className="space-y-3">
            {modules.map((module) => (
              <li key={module.id} className="space-y-2 rounded-xl bg-[var(--fill)] p-3.5 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="type-headline">{module.title}</h3>
                  <span className={module.status === "draft" ? "type-footnote font-semibold text-[var(--k3-warn)]" : "type-footnote font-semibold text-[var(--k3-safe)]"}>
                    {module.status === "draft" ? "Draf" : "Disetujui"}
                  </span>
                </div>
                <p className="type-footnote text-[var(--text-secondary)]">
                  {module.scheduledForDate ? <time dateTime={module.scheduledForDate}>{jakartaDate.format(new Date(module.scheduledForDate))}</time> : "Belum dijadwalkan"}
                  {module.sourceClusterNote && ` · ${module.sourceClusterNote}`}
                </p>
                <a href={module.videoUrl} target="_blank" rel="noreferrer" className="inline-block type-subhead font-semibold text-[var(--tint-primary)]">
                  Buka video ({module.durationSec} detik)
                </a>
                <ModuleQuizPreview quizJson={module.quizJson} />
                {module.status === "draft" && (isHsse ? (
                  <AppleButton size="sm" disabled={approve.isPending} loading={approve.isPending && approve.variables === module.id} onClick={() => approve.mutate(module.id)}>
                    Setujui modul
                  </AppleButton>
                ) : (
                  <a href={inductionHandoffLink(module)} className="apple-pressable inline-flex min-h-9 items-center rounded-xl bg-[var(--bg-surface)] px-3 py-1.5 type-subhead font-semibold text-[var(--tint-primary)] focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
                    Kirim ke HSSE untuk disetujui
                  </a>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-subhead text-[var(--text-secondary)]">{drafts ? "Belum ada modul untuk ditinjau." : "Data modul belum tersedia."}</p>
        )}
      </GlassCard>
    </section>
  );
}
