import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ReportCategorySchema, type ReportCategory } from "@sapa/shared";
import { CameraCapture } from "../components/CameraCapture";
import { MiniMap } from "../components/terminalMap/LazyMiniMap";
import { ApiError, useReportTargets, useSimState, useZones } from "../lib/api";
import { invalidateFieldActions, submitFieldAction } from "../lib/offlineQueue";
import { AppleButton, FIELD_CLASS, GlassCard, SegmentedControl } from "../ui/primitives";

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  ppe_incomplete: "APD tidak lengkap",
  tool_lane_walk: "Berjalan di lajur alat",
  phone_headset: "HP/headset di zona alat",
  near_miss: "Near miss / kondisi tidak aman",
};
const TIME_OPTIONS = [
  { label: "±15 menit lalu", value: "15", minutes: 15 },
  { label: "±1 jam lalu", value: "60", minutes: 60 },
  { label: "Pilih jam", value: "manual", minutes: null },
] as const;
const MAX_PHOTO_BYTES = 50 * 1024;
const fieldClass = `${FIELD_CLASS} mt-1 block`;

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000);
}

export function LaporPage() {
  const queryClient = useQueryClient();
  const { zoneId: detectedZoneId } = useSimState();
  const { data: zones } = useZones();
  const { data: reportTargets } = useReportTargets();
  const [selectedZoneId, setSelectedZoneId] = useState("");
  const [category, setCategory] = useState<ReportCategory>("ppe_incomplete");
  const [description, setDescription] = useState("");
  const [targetUserId, setTargetUserId] = useState("");
  const [timeOption, setTimeOption] = useState<number | null>(15);
  const [quickTime, setQuickTime] = useState(() => minutesAgo(15));
  const [manualTime, setManualTime] = useState("");
  const [isLateShift, setIsLateShift] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const [timeError, setTimeError] = useState(false);
  const zoneId = selectedZoneId || detectedZoneId;

  const submit = useMutation({
    networkMode: "always",
    mutationFn: submitFieldAction,
    onSuccess: (result) => {
      if (result === "sent") invalidateFieldActions(queryClient);
      setDescription("");
      setTargetUserId("");
      setPhoto(null);
      setShowCamera(false);
      setPhotoError(false);
      setAnonymous(false);
      setIsLateShift(false);
      setManualTime("");
      setTimeOption(15);
      setQuickTime(minutesAgo(15));
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.isPending || !description.trim()) return;
    const incident = timeOption === null ? new Date(manualTime) : quickTime;
    if (!Number.isFinite(incident.getTime()) || incident.getTime() > Date.now()) {
      setTimeError(true);
      return;
    }
    setTimeError(false);
    const overOneShift = Date.now() - incident.getTime() > 8 * 60 * 60 * 1000;
    submit.mutate({
      type: "report",
      incidentTime: incident.toISOString(),
      zoneId,
      category,
      description: description.trim(),
      reportedTargetUserId: targetUserId.trim() || undefined,
      photoDataUrl: photo ?? undefined,
      isAnonymous: category === "near_miss" && anonymous,
      isLateShift: (timeOption === null && isLateShift) || overOneShift,
    });
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="type-large-title">Tegur / Lapor</h1>
        <p className="mt-1 type-subhead text-[var(--text-secondary)]">Isi laporan di tempat aman.</p>
      </header>

      <MiniMap height={140} />

      <GlassCard>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <fieldset disabled={submit.isPending} className="min-w-0 space-y-4">
            <fieldset>
              <legend className="type-subhead font-semibold">Jam kejadian</legend>
              <div className="mt-1.5">
                <SegmentedControl
                  ariaLabel="Jam kejadian"
                  value={timeOption === null ? "manual" : String(timeOption)}
                  items={TIME_OPTIONS.map(({ label, value }) => ({ value, label }))}
                  onChange={(val) => {
                    const found = TIME_OPTIONS.find((opt) => opt.value === val);
                    const minutes = found ? found.minutes : null;
                    setTimeOption(minutes);
                    setTimeError(false);
                    if (minutes !== null) setQuickTime(minutesAgo(minutes));
                  }}
                />
              </div>
              {timeOption === null && (
                <div className="mt-2.5 space-y-2">
                  <input
                    aria-label="Tanggal dan jam kejadian"
                    aria-invalid={timeError}
                    className={fieldClass}
                    type="datetime-local"
                    required
                    value={manualTime}
                    onChange={(event) => {
                      setManualTime(event.target.value);
                      setTimeError(false);
                    }}
                  />
                  {timeError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Pilih tanggal dan jam kejadian yang sudah lewat.</p>}
                  <label className="flex items-center gap-2 type-subhead">
                    <input type="checkbox" className="accent-[var(--tint-primary)]" checked={isLateShift} onChange={(event) => setIsLateShift(event.target.checked)} />
                    Kejadian sudah lewat 1 shift
                  </label>
                </div>
              )}
            </fieldset>
            <label className="block type-subhead font-semibold">
              Zona kejadian
              <select className={fieldClass} value={zoneId} onChange={(event) => setSelectedZoneId(event.target.value)}>
                {!zones?.some((zone) => zone.id === zoneId) && <option value={zoneId}>{zoneId}</option>}
                {zones?.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
              </select>
            </label>
            <label className="block type-subhead font-semibold">
              Kategori
              <select
                className={fieldClass}
                value={category}
                onChange={(event) => {
                  setCategory(ReportCategorySchema.parse(event.target.value));
                  setAnonymous(false);
                }}
              >
                {ReportCategorySchema.options.map((option) => <option key={option} value={option}>{CATEGORY_LABELS[option]}</option>)}
              </select>
            </label>
            <label className="block type-subhead font-semibold">
              Keterangan
              <textarea
                className="mt-1 block w-full rounded-[10px] bg-[var(--fill)] px-3 py-2.5 type-body font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]"
                rows={3}
                required
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <label className="block type-subhead font-semibold">
              Pelanggar (jika diketahui)
              <select className={fieldClass} value={targetUserId} onChange={(event) => setTargetUserId(event.target.value)}>
                <option value="">Tidak diketahui</option>
                {reportTargets?.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name} · {target.myhsseId}{target.companyName ? ` · ${target.companyName}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {showCamera ? (
              <div className="space-y-1.5">
                <CameraCapture
                  label="Foto kejadian"
                  hint="Opsional · Maks. 50 KB"
                  facingMode="environment"
                  value={photo}
                  onCapture={(dataUrl) => {
                    setPhotoError(dataUrl.length > MAX_PHOTO_BYTES);
                    setPhoto(dataUrl.length <= MAX_PHOTO_BYTES ? dataUrl : null);
                  }}
                  onClear={() => setPhoto(null)}
                />
                {photoError && <p role="alert" className="type-subhead text-[var(--k3-danger)]">Foto melebihi 50 KB. Ambil ulang foto.</p>}
                <AppleButton
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPhoto(null);
                    setPhotoError(false);
                    setShowCamera(false);
                  }}
                >
                  {photo ? "Hapus foto" : "Tutup kamera"}
                </AppleButton>
              </div>
            ) : (
              <AppleButton variant="secondary" size="sm" onClick={() => setShowCamera(true)}>
                Tambah foto (opsional)
              </AppleButton>
            )}
            <label className="flex min-h-11 items-center gap-2.5 rounded-[10px] bg-[var(--fill)] px-3 type-subhead font-medium has-[:disabled]:text-[var(--text-secondary)]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--tint-primary)]"
                checked={anonymous}
                disabled={category !== "near_miss"}
                onChange={(event) => setAnonymous(event.target.checked)}
              />
              Kirim tanpa nama (khusus near miss)
            </label>
          </fieldset>
          <p className="type-footnote leading-relaxed text-[var(--text-secondary)]">
            +15 poin setelah divalidasi HSSE · laporan palsu −20 · laporan &gt;1 shift dihitung 50%
          </p>
          <AppleButton type="submit" size="lg" fullWidth loading={submit.isPending} disabled={!description.trim()}>
            Kirim laporan
          </AppleButton>
          {submit.isSuccess && (
            <p role="status" className={submit.data === "queued" ? "type-subhead text-[var(--k3-warn)]" : "type-subhead text-[var(--k3-safe)]"}>
              {submit.data === "queued" ? "Laporan tersimpan di perangkat dan akan dikirim saat koneksi kembali." : "Laporan terkirim untuk validasi HSSE."}
            </p>
          )}
          {submit.isError && (
            <p role="alert" className="type-subhead text-[var(--k3-danger)]">
              {submit.error instanceof ApiError && submit.error.code === "INVALID_TARGET_USER"
                ? "Pelanggar tidak ditemukan. Pilih ulang dari daftar atau pilih \"Tidak diketahui\"."
                : "Laporan gagal dikirim atau disimpan. Coba lagi."}
            </p>
          )}
        </form>
      </GlassCard>
    </div>
  );
}
