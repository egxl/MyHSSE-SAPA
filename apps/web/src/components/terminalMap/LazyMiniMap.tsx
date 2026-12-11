import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useZones, useSimState } from "../../lib/api";
import { useMapPalette, hasWebGL } from "./palette";
import type { MiniMapZone } from "./GeoMiniMap";

const GeoMiniMap = lazy(() => import("./GeoMiniMap"));

class MiniBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function MapBody({ zones, zoneId, interactive, onPick }: { zones: MiniMapZone[]; zoneId: string; interactive: boolean; onPick?: (id: string) => void }) {
  const palette = useMapPalette();
  return (
    <MiniBoundary>
      <Suspense fallback={<p role="status" className="absolute inset-0 grid place-items-center type-footnote text-[var(--text-secondary)]">Memuat peta…</p>}>
        <GeoMiniMap zones={zones} zoneId={zoneId} palette={palette} interactive={interactive} onPick={onPick} />
      </Suspense>
    </MiniBoundary>
  );
}

/**
 * Worker map: a ~180px preview that shows where the worker is. Tapping it opens a full-screen
 * sheet. With `pickable` the sheet lets the demo simulator set the zone by tapping a polygon.
 */
export function MiniMap({ height = 180, pickable = false }: { height?: number; pickable?: boolean }) {
  const { zoneId, setZoneId } = useSimState();
  const zonesQuery = useZones();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const zones = zonesQuery.data;
  if (!zones?.length || !hasWebGL()) return null;
  const current = zones.find((zone) => zone.id === zoneId);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Buka peta lokasi${current ? `, Anda di ${current.name}` : ""}`}
        data-map-renderer="mini"
        className="relative block w-full overflow-hidden rounded-2xl text-left"
        style={{ height }}
      >
        <MapBody zones={zones} zoneId={zoneId} interactive={false} />
        <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/55 px-1 text-[9px] text-white">© OpenStreetMap</span>
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/55 px-2 py-1 text-[11px] font-semibold text-white">
          {current ? `Anda di ${current.name}` : "Lokasi Anda"}
        </span>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Peta terminal" className="fixed inset-0 z-[100] flex flex-col bg-black/60">
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
            <p className="type-footnote">
              {pickable ? "Ketuk zona untuk memindahkan lokasi simulasi." : "Poligon zona bersifat ilustratif, bukan batas survei."}
            </p>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-full bg-white/20 px-4 type-subhead font-semibold">
              Tutup
            </button>
          </div>
          <div className="relative flex-1">
            <span className="pointer-events-none absolute bottom-1 right-1 z-10 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
              © OpenStreetMap contributors · OpenFreeMap
            </span>
            <MapBody
              zones={zones}
              zoneId={zoneId}
              interactive
              onPick={pickable ? (id) => { setZoneId(id); setOpen(false); } : undefined}
            />
          </div>
        </div>
      )}
    </>
  );
}
