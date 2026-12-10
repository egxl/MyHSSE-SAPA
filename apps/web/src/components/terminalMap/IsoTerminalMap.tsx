import type { MapPalette } from "./palette";
import { HEAT_LEVEL_VAR, WORLD, workerDotPositions, type MapZone } from "./zoneLayout";

/**
 * Flat fallback for the 3D map: the same floor plan as CSS tiles tilted in perspective.
 * Used without WebGL, with reduced motion, and if the 3D chunk fails to load. Mouse users
 * can click tiles; keyboard and screen-reader users get the zone list under the map.
 */
const SPAN_X = WORLD.maxX - WORLD.minX;
const SPAN_Z = WORLD.maxZ - WORLD.minZ;
const pctX = (x: number) => ((x - WORLD.minX) / SPAN_X) * 100;
const pctZ = (z: number) => ((z - WORLD.minZ) / SPAN_Z) * 100;

/** Same tint strengths as the 3D tiles. */
const TILE_TINT_PCT = { low: 28, mid: 50, high: 68 } as const;

const TILT = "rotateX(48deg) rotateZ(-10deg)";
const UNTILT = "rotateZ(10deg) rotateX(-48deg)";

export interface IsoTerminalMapProps {
  zones: MapZone[];
  palette: MapPalette;
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
}

export function IsoTerminalMap({ zones, palette, selectedId, onSelect }: IsoTerminalMapProps) {
  return (
    <div aria-hidden="true" className="absolute inset-0 grid place-items-center overflow-hidden" style={{ perspective: "1400px" }}>
      <div
        className="relative"
        style={{
          width: "min(60%, 30rem)",
          aspectRatio: `${SPAN_X} / ${SPAN_Z}`,
          transform: TILT,
          transformStyle: "preserve-3d",
        }}
      >
        <div className="absolute inset-0 rounded-2xl" style={{ background: palette.ground, boxShadow: "0 30px 60px rgba(0,0,0,0.25)" }} />
        <div className="absolute inset-x-0 top-0 rounded-t-2xl" style={{ height: `${pctZ(WORLD.waterEdgeZ)}%`, background: palette.water }} />
        {zones.map((zone) => {
          const { x, z, w, d } = zone.layout;
          const selected = zone.zoneId === selectedId;
          return (
            <button
              key={zone.zoneId}
              type="button"
              tabIndex={-1}
              onClick={() => onSelect(zone.zoneId)}
              className="iso-tile absolute rounded-md"
              style={{
                left: `${pctX(x - w / 2) + 0.4}%`,
                top: `${pctZ(z - d / 2) + 0.5}%`,
                width: `${(w / SPAN_X) * 100 - 0.8}%`,
                height: `${(d / SPAN_Z) * 100 - 1}%`,
                background: `color-mix(in srgb, ${HEAT_LEVEL_VAR[zone.level]} ${TILE_TINT_PCT[zone.level]}%, ${palette.tileBase})`,
                outline: selected ? "2px solid var(--tint-primary)" : undefined,
                outlineOffset: 2,
                transformStyle: "preserve-3d",
              }}
            >
              {workerDotPositions(zone).map((dot, i) => (
                <span
                  key={i}
                  className="absolute size-1.5 rounded-full"
                  style={{
                    left: `${((dot.x - (x - w / 2)) / w) * 100}%`,
                    top: `${((dot.z - (z - d / 2)) / d) * 100}%`,
                    background: palette.worker,
                    boxShadow: "0 0 0 1px rgba(0,0,0,0.35)",
                  }}
                />
              ))}
              {zone.stopWork && <span className="iso-beacon" data-status={zone.stopWork} />}
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2" style={{ transformStyle: "preserve-3d" }}>
                <span
                  className="block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-tight"
                  style={{
                    transform: UNTILT,
                    transformOrigin: "bottom center",
                    background: "color-mix(in srgb, var(--bg-surface) 84%, transparent)",
                    color: "var(--text-primary)",
                  }}
                >
                  {zone.name} · <span className="apple-tabular">{zone.value}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
