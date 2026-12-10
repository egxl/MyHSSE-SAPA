import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { DashboardOverviewResponse } from "../lib/api";
import { formatK3Time } from "../pages/InfoK3Page";
import { GlassCard, SegmentedControl } from "../ui/primitives";
import { REPORT_QUEUE_QUERY_KEY, type ReportQueueGroup } from "./DashboardReportQueuePanel";
import { apiFetch } from "../lib/api";
import { fetchActiveStopWork, STOP_WORK_ACTIVE_QUERY_KEY } from "./DashboardStopWorkBanner";
import { LazyGeoMap } from "./terminalMap/LazyGeoMap";
import { TerminalMap } from "./terminalMap/TerminalMap";
import {
  buildMapZones,
  HEAT_LEVEL_VAR,
  HEATMAP_MODE_KEYS,
  HEATMAP_MODES,
  type HeatmapMode,
  type ZoneKind,
} from "./terminalMap/zoneLayout";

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
        <h2 id="dashboard-danger-zone-title" className="type-title-3">Zona rawan</h2>
        {zones && zones.length > 0 ? (
          <div tabIndex={0} role="region" aria-label="Tabel zona rawan" className="overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
            <table className="w-full border-collapse text-left type-subhead [&_td]:px-2 [&_td]:py-2.5 [&_th]:px-2 [&_th]:py-2">
              <thead className="type-footnote text-[var(--text-secondary)]">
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
                  <tr key={zone.zoneId} className="border-t-[0.5px] border-[var(--separator)]">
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
          <p className="type-subhead text-[var(--text-secondary)]">{zones ? "Tidak ada zona rawan dalam periode ini." : "Data zona rawan belum tersedia."}</p>
        )}
        <div className="space-y-2 border-t-[0.5px] border-[var(--separator)] pt-3">
          <h3 className="type-headline">Kronologi 90 hari</h3>
          {chronology && chronology.length > 0 ? chronology.map((incident) => (
            <details key={incident.id} className="rounded-xl bg-[var(--fill)] p-3 type-subhead [overflow-wrap:anywhere]">
              <summary className="cursor-pointer rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]">
                {incident.zoneName} · {incident.summary}
              </summary>
              <time dateTime={incident.occurredAt} className="mt-2 block type-footnote text-[var(--text-secondary)]">{formatK3Time(incident.occurredAt)}</time>
              <p className="mt-2 whitespace-pre-wrap">{incident.chronology}</p>
            </details>
          )) : (
            <p className="type-subhead text-[var(--text-secondary)]">{chronology ? "Tidak ada kecelakaan tercatat dalam 90 hari." : "Data kronologi belum tersedia."}</p>
          )}
        </div>
      </GlassCard>
    </section>
  );
}

const ZONE_KIND_LABEL: Record<ZoneKind, string> = {
  dock: "Dermaga",
  yard: "Lapangan penumpukan",
  block: "Blok kontainer",
  gate: "Gerbang",
  rest: "Area istirahat",
};

interface HeatmapPanelProps {
  zones?: DashboardOverviewResponse["heatmapZones"];
  dangerZones?: DashboardOverviewResponse["dangerZones"];
}

/**
 * "Peta Terminal Live": the heat map drawn on the terminal floor plan (3D when the device
 * allows), plus the zone list as the accessible version of the same data.
 */
export function DashboardHeatmapPanel({ zones, dangerZones }: HeatmapPanelProps) {
  const [mode, setMode] = useState<HeatmapMode>("density");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 3D | Peta, kept in the URL (?view=map) so scenario links and the demo script can pick it.
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get("view") === "map" ? "map" : "3d";
  const setView = (next: "3d" | "map") =>
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === "map") params.set("view", "map");
        else params.delete("view");
        return params;
      },
      { replace: true },
    );
  const stopWorkQuery = useQuery({ queryKey: STOP_WORK_ACTIVE_QUERY_KEY, queryFn: fetchActiveStopWork });
  const events = useMemo(() => stopWorkQuery.data?.events ?? [], [stopWorkQuery.data]);

  // Pending hazard reports become pins on the real map (same query the queue panel polls).
  const reportQueue = useQuery({
    queryKey: REPORT_QUEUE_QUERY_KEY,
    queryFn: () => apiFetch<{ items: ReportQueueGroup[] }>("/api/reports/queue"),
    refetchInterval: 2500,
    enabled: view === "map",
  });
  const reportPins = useMemo(
    () =>
      (reportQueue.data?.items ?? [])
        .filter((group) => group.status === "pending")
        .map((group) => ({ id: group.id, zoneId: group.zoneId, label: group.description })),
    [reportQueue.data],
  );
  const orbit = searchParams.get("orbit") === "1";
  // ?focus=<zoneId> (demo script) selects a zone so the map centres on it.
  const focusParam = searchParams.get("focus");
  useEffect(() => {
    if (focusParam) setSelectedId(focusParam);
  }, [focusParam]);

  const stopWorkByZone = useMemo(() => {
    const byZone = new Map<string, "active" | "cleared">();
    for (const event of events) {
      if (event.status === "active" || !byZone.has(event.zoneId)) byZone.set(event.zoneId, event.status);
    }
    return byZone;
  }, [events]);
  const mapZones = useMemo(() => buildMapZones(zones ?? [], mode, stopWorkByZone), [zones, mode, stopWorkByZone]);
  const max = Math.max(0, ...mapZones.map((zone) => zone.value));

  // A new active Stop Work pulls the map to its zone (camera eases there in 3D).
  const newestActiveZoneId =
    events
      .filter((event) => event.status === "active")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.zoneId ?? null;
  useEffect(() => {
    if (newestActiveZoneId) setSelectedId(newestActiveZoneId);
  }, [newestActiveZoneId]);

  const toggleZone = (zoneId: string) => setSelectedId((current) => (current === zoneId ? null : zoneId));
  const selected = mapZones.find((zone) => zone.zoneId === selectedId) ?? null;
  const selectedRaw = zones?.find((zone) => zone.zoneId === selectedId);
  const selectedDanger = dangerZones?.find((zone) => zone.zoneId === selectedId);
  const unit = HEATMAP_MODES[mode].unit;

  return (
    <section aria-labelledby="dashboard-heatmap-title" className="min-w-0">
      <GlassCard padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="dashboard-heatmap-title" className="type-title-3">Peta Terminal Live</h2>
            <p className="type-footnote text-[var(--text-secondary)]">Heat map zona · klik zona untuk detail</p>
          </div>
          <SegmentedControl
            ariaLabel="Tampilan peta"
            value={view}
            onChange={(val) => setView(val as "3d" | "map")}
            items={[
              { value: "3d", label: "3D" },
              { value: "map", label: "Peta" },
            ]}
          />
          <SegmentedControl
            ariaLabel="Mode heat map"
            value={mode}
            onChange={(val) => setMode(val as HeatmapMode)}
            items={HEATMAP_MODE_KEYS.map((key) => ({ value: key, label: HEATMAP_MODES[key].label }))}
          />
        </div>

        {zones && zones.length > 0 ? (
          <>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
              {view === "map" ? (
                <LazyGeoMap zones={mapZones} reports={reportPins} orbit={orbit} selectedId={selectedId} onSelect={toggleZone} />
              ) : (
                <TerminalMap zones={mapZones} selectedId={selectedId} onSelect={toggleZone} />
              )}
              <aside aria-label="Detail zona" className="flex flex-col gap-4 rounded-2xl bg-[var(--fill)] p-4">
                <div aria-live="polite" className="min-h-0 flex-1 space-y-3">
                  {selected && selectedRaw ? (
                    <>
                      <div>
                        <p className="type-footnote text-[var(--text-secondary)]">
                          {ZONE_KIND_LABEL[selected.layout.kind]} · {selected.code}
                        </p>
                        <h3 className="type-headline">{selected.name}</h3>
                      </div>
                      {selected.stopWork && (
                        <p
                          className="rounded-xl px-3 py-2 type-footnote font-semibold"
                          style={{
                            color: selected.stopWork === "active" ? "var(--k3-danger)" : "var(--k3-warn)",
                            backgroundColor: selected.stopWork === "active" ? "var(--k3-danger-soft)" : "var(--k3-warn-soft)",
                          }}
                        >
                          {selected.stopWork === "active" ? "Stop Work aktif · pekerjaan dihentikan" : "Area dinyatakan aman · menunggu validasi HSSE"}
                        </p>
                      )}
                      <dl className="grid grid-cols-2 gap-2 apple-tabular">
                        <ZoneStat label="Orang di zona" value={selectedRaw.density} />
                        <ZoneStat label="Laporan 7 hari" value={selectedRaw.reports7d} />
                        <ZoneStat label="Kecelakaan 90 hari" value={selectedRaw.incidents90d} />
                        {selectedDanger && (
                          <>
                            <ZoneStat label="Pelanggaran 30 hari" value={selectedDanger.violations30d} />
                            <ZoneStat label="Near miss 30 hari" value={selectedDanger.nearMisses30d} />
                            <div className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-2">
                              <dt className="type-footnote text-[var(--text-secondary)]">Tren</dt>
                              <dd className="type-subhead font-semibold" style={{ color: trends[selectedDanger.trend].color }}>
                                {trends[selectedDanger.trend].label}
                              </dd>
                            </div>
                          </>
                        )}
                      </dl>
                    </>
                  ) : (
                    <p className="type-subhead text-[var(--text-secondary)]">Pilih zona di peta atau di daftar untuk melihat detailnya.</p>
                  )}
                </div>
                <ul aria-label="Legenda peta" className="space-y-1.5 border-t-[0.5px] border-[var(--separator)] pt-3 type-footnote text-[var(--text-secondary)]">
                  <LegendItem swatch="var(--k3-safe)" label={`Rendah (di bawah ⅓ maks.)`} />
                  <LegendItem swatch="var(--k3-warn)" label="Sedang" />
                  <LegendItem swatch="var(--k3-danger)" label="Tinggi (⅔ maks. ke atas)" />
                  <LegendItem swatch="#f4ff52" round label="Pekerja di lokasi" />
                  <LegendItem swatch="var(--k3-danger)" ring label="Stop Work aktif" />
                </ul>
              </aside>
            </div>

            <ul aria-label="Daftar zona" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
              {mapZones.map((zone) => {
                const intensity = max > 0 ? zone.value / max : 0;
                const isSelected = zone.zoneId === selectedId;
                return (
                  <li key={zone.zoneId} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => toggleZone(zone.zoneId)}
                      className="w-full min-w-0 space-y-1.5 rounded-xl bg-[var(--fill)] p-3 text-left [overflow-wrap:anywhere] transition-[box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-[var(--tint-primary)]"
                      style={{ boxShadow: isSelected ? "inset 0 0 0 2px var(--tint-primary)" : undefined }}
                    >
                      <span className="flex items-center gap-1.5 type-footnote font-semibold">
                        {zone.stopWork && (
                          <span
                            aria-label={zone.stopWork === "active" ? "Stop Work aktif" : "Menunggu validasi Stop Work"}
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: zone.stopWork === "active" ? "var(--k3-danger)" : "var(--k3-warn)" }}
                          />
                        )}
                        {zone.name}
                      </span>
                      <span className="block apple-tabular type-subhead"><strong>{zone.value}</strong> {unit}</span>
                      <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface)]">
                        <span className="block h-full rounded-full" style={{ width: `${intensity * 100}%`, backgroundColor: HEAT_LEVEL_VAR[zone.level] }} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {max > 0 && <p className="type-footnote apple-tabular text-[var(--text-secondary)]">Skala antar zona 0–{max} {unit}</p>}
          </>
        ) : (
          <p className="type-subhead text-[var(--text-secondary)]">{zones ? "Belum ada zona terdaftar." : "Data heat map belum tersedia."}</p>
        )}
      </GlassCard>
    </section>
  );
}

function ZoneStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-2">
      <dt className="type-footnote text-[var(--text-secondary)]">{label}</dt>
      <dd className="type-headline">{value}</dd>
    </div>
  );
}

function LegendItem({ swatch, label, round, ring }: { swatch: string; label: string; round?: boolean; ring?: boolean }) {
  return (
    <li className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className={`inline-block size-3 shrink-0 ${round || ring ? "rounded-full" : "rounded-[3px]"}`}
        style={ring ? { boxShadow: `inset 0 0 0 2px ${swatch}` } : { backgroundColor: swatch, boxShadow: round ? "0 0 0 1px rgba(0,0,0,0.35)" : undefined }}
      />
      {label}
    </li>
  );
}
