import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { StopWorkHazardTypeSchema, type StopWorkHazardType } from "@sapa/shared";
import { AlertTriangle, MapPin } from "lucide-react";
import { useSimState, useZones } from "../lib/api";
import { invalidateFieldActions, submitFieldAction } from "../lib/offlineQueue";
import { AppleButton, GlassCard, SectionHeader } from "../ui/primitives";

const HAZARD_LABELS: Record<StopWorkHazardType, string> = {
  blind_spot: "Orang berada di blind spot alat",
  unstable_load: "Muatan tidak stabil",
  severe_weather: "Cuaca ekstrem",
  other_life_threat: "Bahaya lain yang mengancam jiwa",
};

export function StopWorkPage() {
  const queryClient = useQueryClient();
  const { zoneId } = useSimState();
  const { data: zones } = useZones();
  const zone = zones?.find((item) => item.id === zoneId);
  const [hazardType, setHazardType] = useState<StopWorkHazardType | null>(null);

  const submit = useMutation({
    networkMode: "always",
    mutationFn: submitFieldAction,
    onSuccess: (result) => {
      if (result === "sent") invalidateFieldActions(queryClient);
      setHazardType(null);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hazardType || submit.isPending) return;
    navigator.vibrate?.(220);
    submit.mutate({ type: "stop_work", zoneId, hazardType, gpsDetected: true });
  }

  return (
    <div className="space-y-5">
      <h1 className="type-large-title">Stop Work Authority</h1>

      <div className="flex items-center gap-2.5 rounded-xl bg-[var(--k3-danger-soft)] px-4 py-3 type-subhead font-semibold text-[var(--k3-danger)]">
        <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" />
        Hentikan pekerjaan bila ada bahaya yang mengancam jiwa
      </div>

      <form className="space-y-5" onSubmit={handleSubmit}>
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

        <AppleButton type="submit" variant="danger" size="lg" fullWidth disabled={!hazardType} loading={submit.isPending}>
          Kirim Stop Work
        </AppleButton>

        {submit.isSuccess && (
          <p role="status" className={submit.data === "queued" ? "type-subhead text-[var(--k3-warn)]" : "type-subhead text-[var(--k3-safe)]"}>
            {submit.data === "queued"
              ? "Stop Work tersimpan di perangkat. Hubungi pengawas atau pos K3 lewat radio sambil menunggu koneksi."
              : "Stop Work terkirim ke pengawas lapangan dan HSSE."}
          </p>
        )}
        {submit.isError && (
          <p role="alert" className="type-subhead text-[var(--k3-danger)]">
            Stop Work gagal dikirim atau disimpan. Hubungi pengawas atau pos K3.
          </p>
        )}
      </form>
    </div>
  );
}
