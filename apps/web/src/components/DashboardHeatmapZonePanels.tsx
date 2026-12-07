import { useState } from "react";
import type { DashboardOverviewResponse } from "../lib/api";
import { formatK3Time } from "../pages/InfoK3Page";
import { AppleButton, GlassCard } from "../ui/primitives";

const heatmapModes = {
  density: { label: "Kepadatan orang", unit: "orang" },
  reports7d: { label: "Laporan 7 hari", unit: "laporan" },
  incidents90d: { label: "Kecelakaan 90 hari", unit: "kecelakaan" },
} as const;
type HeatmapMode = keyof typeof heatmapModes;
const modeKeys = ["density", "reports7d", "incidents90d"] as const;

const trends = {
  up: { label: "↑ Naik", color: "var(--k3-danger)" },
  flat: { label: "→ Tetap", color: "var(--text-secondary)" },
  down: { label: "↓ Turun", color: "var(--k3-safe)" },
};

interface DangerZoneProps {
  zones?: DashboardOverviewResponse["dangerZones"];
  chronology?: DashboardOverviewResponse["incidentChronologies90d"];
}

export function DashboardDangerZonePanel({ zones, chronology }: DangerZoneProps) {
  return (
    <section aria-labelledby="dashboard-danger-zone-title" className="min-w-0">
      <GlassCard padding="lg" className="h-full space-y-4">
        <h2 id="dashboard-danger-zone-title" className="apple-display text-xl font-bold">Zona rawan</h2>
        {zones && zones.length > 0 ? (
          <div tabIndex={0} role="region" aria-label="Tabel zona rawan" className="overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
            <table className="w-full border-collapse text-left text-sm [&_td]:px-2 [&_td]:py-2.5 [&_th]:px-2 [&_th]:py-2">
              <thead className="text-xs text-[var(--text-secondary)]">
                <tr>
                  <th scope="col">Zona</th>
                  <th scope="col">Pelanggaran <span className="whitespace-nowrap">30 hari</span></th>
                  <th scope="col">Near miss <span className="whitespace-nowrap">30 hari</span></th>
                  <th scope="col">Kecelakaan <span className="whitespace-nowrap">30 hari</span></th>
                  <th scope="col">Kecelakaan <span className="whitespace-nowrap">90 hari</span></th>
                  <th scope="col">Tren</th>
                </tr>
              </thead>
              <tbody className="apple-tabular">
                {zones.map((zone) => (
                  <tr key={zone.zoneId} className="border-t border-[var(--border-subtle)]">
                    <th scope="row" className="font-semibold">{zone.zoneName}</th>
                    <td>{zone.violations30d}</td>
                    <td>{zone.nearMisses30d}</td>
                    <td>{zone.incidents30d}</td>
                    <td>{zone.incidents90d}</td>
                    <td className="whitespace-nowrap font-medium" style={{ color: trends[zone.trend].color }}>{trends[zone.trend].label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">{zones ? "Tidak ada zona rawan dalam periode ini." : "Data zona rawan belum tersedia."}</p>
        )}
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <h3 className="font-semibold">Kronologi 90 hari</h3>
          {chronology && chronology.length > 0 ? chronology.map((incident) => (
            <details key={incident.id} className="rounded-xl bg-[var(--bg-surface-secondary)] p-3 text-sm [overflow-wrap:anywhere]">
              <summary className="cursor-pointer rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
                {incident.zoneName} · {incident.summary}
              </summary>
              <time dateTime={incident.occurredAt} className="mt-2 block text-xs text-[var(--text-secondary)]">{formatK3Time(incident.occurredAt)}</time>
              <p className="mt-2 whitespace-pre-wrap">{incident.chronology}</p>
            </details>
          )) : (
            <p className="text-sm text-[var(--text-secondary)]">{chronology ? "Tidak ada kecelakaan tercatat dalam 90 hari." : "Data kronologi belum tersedia."}</p>
          )}
        </div>
      </GlassCard>
    </section>
  );
}

export function DashboardHeatmapPanel({ zones }: { zones?: DashboardOverviewResponse["heatmapZones"] }) {
  const [mode, setMode] = useState<HeatmapMode>("density");
  const max = Math.max(0, ...(zones ?? []).map((zone) => zone[mode]));

  return (
    <section aria-labelledby="dashboard-heatmap-title" className="min-w-0">
      <GlassCard padding="lg" className="h-full space-y-4">
        <h2 id="dashboard-heatmap-title" className="apple-display text-xl font-bold">Heat map zona</h2>
        <div role="group" aria-label="Mode heat map" className="flex w-fit flex-wrap gap-1 rounded-xl bg-[var(--bg-surface-secondary)] p-1">
          {modeKeys.map((key) => (
            <AppleButton key={key} size="sm" variant={mode === key ? "primary" : "ghost"} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {heatmapModes[key].label}
            </AppleButton>
          ))}
        </div>
        {zones && zones.length > 0 ? (
          <>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {zones.map((zone) => {
                const value = zone[mode];
                const intensity = max > 0 ? value / max : 0;
                const fill = intensity >= 2 / 3 ? "var(--k3-danger)" : intensity >= 1 / 3 ? "var(--k3-warn)" : "var(--k3-safe)";
                return (
                  <li key={zone.zoneId} className="min-w-0 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 [overflow-wrap:anywhere]">
                    <p className="text-xs font-semibold">{zone.name}</p>
                    <p className="apple-tabular text-sm"><strong>{value}</strong> {heatmapModes[mode].unit}</p>
                    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-secondary)]">
                      <div className="h-full rounded-full" style={{ width: `${intensity * 100}%`, backgroundColor: fill }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            {max > 0 && <p className="text-xs text-[var(--text-secondary)]">Skala antar zona 0–{max} {heatmapModes[mode].unit}</p>}
          </>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">{zones ? "Belum ada zona terdaftar." : "Data heat map belum tersedia."}</p>
        )}
      </GlassCard>
    </section>
  );
}
