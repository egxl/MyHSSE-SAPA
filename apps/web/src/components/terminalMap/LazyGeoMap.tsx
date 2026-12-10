import { Component, lazy, Suspense, type ReactNode } from "react";
import { hasWebGL, useMapPalette } from "./palette";
import { TerminalMap } from "./TerminalMap";
import type { MapZone } from "./zoneLayout";

// MapLibre (about 250 KB gzipped) only loads when the real map is first shown.
import type { MapReportPin } from "./GeoTerminalMap";
const GeoTerminalMap = lazy(() => import("./GeoTerminalMap"));

class GeoErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("Peta nyata tidak tersedia, memakai peta terminal.", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface LazyGeoMapProps {
  zones: MapZone[];
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
  reports?: MapReportPin[];
  orbit?: boolean;
}

/** Real basemap view of the terminal; falls back to the 3D/CSS terminal map without WebGL. */
export function LazyGeoMap({ zones, selectedId, onSelect, reports, orbit }: LazyGeoMapProps) {
  const palette = useMapPalette();
  const fallback = <TerminalMap zones={zones} selectedId={selectedId} onSelect={onSelect} />;
  if (!hasWebGL()) return fallback;

  return (
    <div
      className="relative h-[380px] overflow-hidden rounded-2xl lg:h-[440px]"
      style={{ background: palette.ground }}
      data-map-renderer="geo"
    >
      <GeoErrorBoundary fallback={fallback}>
        <Suspense
          fallback={
            <p role="status" className="absolute inset-0 grid place-items-center type-footnote text-[var(--text-secondary)]">
              Memuat peta…
            </p>
          }
        >
          <GeoTerminalMap zones={zones} reports={reports} orbit={orbit} selectedId={selectedId} onSelect={onSelect} palette={palette} />
        </Suspense>
      </GeoErrorBoundary>
      <p className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/50 px-2 py-1 text-[10px] text-white">
        Poligon zona bersifat ilustratif, bukan batas survei.
      </p>
    </div>
  );
}
