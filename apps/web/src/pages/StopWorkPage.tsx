import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StopWorkHazardTypeSchema, type StopWorkHazardType } from "@sapa/shared";
import { AlertTriangle, CheckCircle2, MapPin, Radio, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { HoldToConfirmButton } from "../components/HoldToConfirmButton";
import { MiniMap } from "../components/terminalMap/LazyMiniMap";
import { apiFetch, DASHBOARD_POLL_MS, useSimState, useZones, type StopWorkSummary } from "../lib/api";
import { invalidateFieldActions, submitFieldAction } from "../lib/offlineQueue";
import { AppleButton, EASE_OUT, GlassCard, SectionHeader } from "../ui/primitives";
import { formatK3Time } from "./InfoK3Page";

const HAZARD_LABELS: Record<StopWorkHazardType, string> = {
  blind_spot: "Orang berada di blind spot alat",
  unstable_load: "Muatan tidak stabil",
  severe_weather: "Cuaca ekstrem",
  other_life_threat: "Bahaya lain yang mengancam jiwa",
};

interface SentStopWork {
  clientId: string;
  hazardType: StopWorkHazardType;
  zoneName: string;
  sentAt: string;
  delivery: "sent" | "queued";
}

type LiveStatus = "active" | "cleared" | "closed" | "unknown";

const STATUS_COPY: Record<LiveStatus, { label: string; tone: string; live: boolean }> = {
  active: { label: "Pekerjaan dihentikan · menunggu pengawas", tone: "var(--k3-danger)", live: true },
  cleared: { label: "Area dinyatakan aman · menunggu validasi HSSE", tone: "var(--k3-warn)", live: true },
  closed: { label: "Selesai ditinjau HSSE", tone: "var(--k3-safe)", live: false },
  unknown: { label: "Menunggu sinkronisasi", tone: "var(--k3-warn)", live: true },
};

/** Live status of the Stop Work this person sent, from the shared active list. */
function useSentStatus(sent: SentStopWork | null): LiveStatus {
  const [seen, setSeen] = useState(false);
  const active = useQuery({
    queryKey: ["stop-work", "active"],
    queryFn: () => apiFetch<{ events: StopWorkSummary[] }>("/api/stop-work/active"),
    enabled: sent?.delivery === "sent",
    refetchInterval: DASHBOARD_POLL_MS,
  });
  const event = active.data?.events.find((item) => item.clientId === sent?.clientId);
  useEffect(() => {
    if (event) setSeen(true);
  }, [event]);

  if (!sent || sent.delivery === "queued" || !active.data) return "unknown";
  if (event) return event.status === "cleared" ? "cleared" : "active";
  // Gone from the active list after we saw it: HSSE validated (or rejected) it.
  return seen ? "closed" : "active";
}

function StopWorkConfirmation({ sent, onAnother }: { sent: SentStopWork; onAnother: () => void }) {
  const status = useSentStatus(sent);
  const copy = STATUS_COPY[sent.delivery === "queued" ? "unknown" : status];
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
      className="space-y-4"
    >
      <GlassCard padding="lg" className="space-y-4" role="status">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--k3-danger-soft)] text-[var(--k3-danger)]">
            <AlertTriangle aria-hidden="true" className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2 className="type-title-2">
              {sent.delivery === "queued" ? "Stop Work tersimpan" : "Stop Work terkirim"}
            </h2>
            <p className="type-subhead text-[var(--text-secondary)]">
              <time dateTime={sent.sentAt}>{formatK3Time(sent.sentAt)}</time>
            </p>
          </div>
        </div>

        <dl className="grouped-rows rounded-xl bg-[var(--fill)] type-subhead">
          <div className="flex justify-between gap-3 px-3 py-2.5">
            <dt className="text-[var(--text-secondary)]">Bahaya</dt>
            <dd className="text-right font-semibold">{HAZARD_LABELS[sent.hazardType]}</dd>
          </div>
          <div className="flex justify-between gap-3 px-3 py-2.5">
            <dt className="text-[var(--text-secondary)]">Lokasi</dt>
            <dd className="text-right font-semibold">{sent.zoneName}</dd>
          </div>
          <div className="flex justify-between gap-3 px-3 py-2.5">
            <dt className="text-[var(--text-secondary)]">Diberitahu</dt>
            <dd className="text-right font-semibold">
              {sent.delivery === "queued" ? "Terkirim saat online" : "Pengawas lapangan & Tim HSSE"}
            </dd>
          </div>
        </dl>

        <p
          className="flex items-center gap-2 rounded-xl px-3 py-2 type-footnote font-semibold"
          style={{ color: copy.tone, backgroundColor: `color-mix(in srgb, ${copy.tone} 14%, transparent)` }}
        >
          {copy.live ? (
            <motion.span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: copy.tone }}
              animate={{ opacity: [1, 0.25, 1] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            />
          ) : (
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
          )}
          <span>{copy.label}</span>
        </p>

        {sent.delivery === "queued" ? (
          <p className="flex items-start gap-2 type-subhead text-[var(--k3-warn)]">
            <Radio aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            Hubungi pengawas atau pos K3 lewat radio sambil menunggu koneksi.
          </p>
        ) : (
          <p className="flex items-start gap-2 type-subhead text-[var(--text-secondary)]">
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--k3-safe)]" />
            Tetap di posisi aman. Jangan lanjutkan pekerjaan sampai pengawas menyatakan area aman.
          </p>
        )}
      </GlassCard>
      <AppleButton variant="secondary" fullWidth onClick={onAnother}>
        Laporkan bahaya lain
      </AppleButton>
    </motion.div>
  );
}

export function StopWorkPage() {
  const queryClient = useQueryClient();
  const { zoneId } = useSimState();
  const { data: zones } = useZones();
  const zone = zones?.find((item) => item.id === zoneId);
  const [hazardType, setHazardType] = useState<StopWorkHazardType | null>(null);
  const [sent, setSent] = useState<SentStopWork | null>(null);

  const submit = useMutation({
    networkMode: "always",
    mutationFn: submitFieldAction,
    onSuccess: (result, action) => {
      if (result === "sent") invalidateFieldActions(queryClient);
      if (action.type !== "stop_work" || !action.clientId) return;
      setSent({
        clientId: action.clientId,
        hazardType: action.hazardType,
        zoneName: zone?.name ?? action.zoneId,
        sentAt: new Date().toISOString(),
        delivery: result,
      });
      setHazardType(null);
    },
  });

  function send() {
    if (!hazardType || submit.isPending) return;
    submit.mutate({ type: "stop_work", clientId: crypto.randomUUID(), zoneId, hazardType, gpsDetected: true });
  }

  if (sent) {
    return (
      <div className="space-y-5">
        <h1 className="type-large-title">Stop Work Authority</h1>
        <StopWorkConfirmation sent={sent} onAnother={() => { setSent(null); submit.reset(); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="type-large-title">Stop Work Authority</h1>

      <div className="flex items-center gap-2.5 rounded-xl bg-[var(--k3-danger-soft)] px-4 py-3 type-subhead font-semibold text-[var(--k3-danger)]">
        <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" />
        Hentikan pekerjaan bila ada bahaya yang mengancam jiwa
      </div>

      <MiniMap height={140} />

      <form className="space-y-5" onSubmit={(event) => event.preventDefault()}>
        <fieldset disabled={submit.isPending}>
          <SectionHeader as="p">Bahaya yang Anda lihat</SectionHeader>
          <GlassCard inset>
            {StopWorkHazardTypeSchema.options.map((option) => (
              <label
                key={option}
                className="apple-pressable flex min-h-12 cursor-pointer items-center gap-3 px-4 py-3 type-body has-[:checked]:bg-[var(--k3-danger-soft)]"
              >
                <input
                  type="radio"
                  name="hazard"
                  className="h-4 w-4 shrink-0 accent-[var(--k3-danger)]"
                  value={option}
                  checked={hazardType === option}
                  onChange={() => setHazardType(option)}
                />
                <span>{HAZARD_LABELS[option]}</span>
              </label>
            ))}
          </GlassCard>
        </fieldset>

        <p className="flex items-center gap-2 px-1 type-subhead text-[var(--text-secondary)]">
          <MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--tint-primary)]" />
          <span><strong>{zone?.name ?? zoneId}</strong> · Dari GPS/Sim</span>
        </p>

        <div className="space-y-2">
          <HoldToConfirmButton
            ariaLabel="Tahan untuk kirim Stop Work"
            disabled={!hazardType}
            loading={submit.isPending}
            onConfirm={send}
          >
            Tahan untuk kirim Stop Work
          </HoldToConfirmButton>
          <p className="text-center type-footnote text-[var(--text-secondary)]">
            {hazardType ? "Tekan dan tahan 1,5 detik" : "Pilih jenis bahaya terlebih dahulu"}
          </p>
        </div>

        {submit.isError && (
          <p role="alert" className="type-subhead text-[var(--k3-danger)]">
            Stop Work gagal dikirim atau disimpan. Hubungi pengawas atau pos K3.
          </p>
        )}
      </form>
    </div>
  );
}
