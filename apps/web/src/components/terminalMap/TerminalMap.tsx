import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { IsoTerminalMap } from "./IsoTerminalMap";
import { hasWebGL, useMapPalette } from "./palette";
import type { MapZone } from "./zoneLayout";

const TerminalScene3D = lazy(() => import("./TerminalScene3D"));

class MapErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("Peta 3D tidak tersedia, memakai peta datar.", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface TerminalMapProps {
  zones: MapZone[];
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
}

/**
 * Picks the renderer: the lazy WebGL scene when the device can run it and the user hasn't
 * asked for reduced motion, otherwise the CSS map. Both read the same floor plan.
 */
export function TerminalMap({ zones, selectedId, onSelect }: TerminalMapProps) {
  const reduceMotion = useReducedMotion();
  const palette = useMapPalette();
  const [webgl] = useState(hasWebGL);
  // `?map=flat` forces the CSS map, e.g. on a demo laptop whose GPU struggles.
  const [forceFlat] = useState(() => new URLSearchParams(window.location.search).get("map") === "flat");
  const use3d = webgl && !reduceMotion && !forceFlat;
  const flat = <IsoTerminalMap zones={zones} palette={palette} selectedId={selectedId} onSelect={onSelect} />;

  return (
    <div
      className="relative h-[380px] overflow-hidden rounded-2xl lg:h-[440px]"
      style={{ background: `linear-gradient(to bottom, ${palette.water}, ${palette.ground})` }}
      data-map-renderer={use3d ? "3d" : "css"}
    >
      {use3d ? (
        <MapErrorBoundary fallback={flat}>
          <Suspense
            fallback={
              <p role="status" className="absolute inset-0 grid place-items-center type-footnote text-[var(--text-secondary)]">
                Memuat peta 3D…
              </p>
            }
          >
            <TerminalScene3D zones={zones} palette={palette} selectedId={selectedId} onSelect={onSelect} />
          </Suspense>
        </MapErrorBoundary>
      ) : (
        flat
      )}
    </div>
  );
}
