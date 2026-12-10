import type { DashboardOverviewResponse } from "../../lib/api";

/**
 * Static floor plan of the terminal. Zones have no coordinates in the schema, so the map
 * places them by zone code. Units are world units of the 3D scene: x runs west→east,
 * z runs from the water (negative) to the land side (positive). The CSS fallback map
 * converts the same numbers to percentages, so both maps always agree.
 */
export type ZoneKind = "dock" | "yard" | "block" | "gate" | "rest";

export interface ZoneLayout {
  /** Tile centre. */
  x: number;
  z: number;
  /** Tile width (x) and depth (z). */
  w: number;
  d: number;
  kind: ZoneKind;
}

const COLS = [-7, 0, 7] as const;

export const ZONE_LAYOUT: Record<string, ZoneLayout> = {
  "DRM-A": { x: COLS[0], z: -7, w: 6, d: 2.6, kind: "dock" },
  "DRM-B": { x: COLS[1], z: -7, w: 6, d: 2.6, kind: "dock" },
  "DRM-C": { x: COLS[2], z: -7, w: 6, d: 2.6, kind: "dock" },
  "LAP-A": { x: COLS[0], z: -2.4, w: 6, d: 4.4, kind: "yard" },
  "LAP-B": { x: COLS[1], z: -2.4, w: 6, d: 4.4, kind: "yard" },
  "LAP-C": { x: COLS[2], z: -2.4, w: 6, d: 4.4, kind: "yard" },
  "BLOK-C1": { x: COLS[0], z: 2.6, w: 6, d: 3.6, kind: "block" },
  "BLOK-C2": { x: COLS[1], z: 2.6, w: 6, d: 3.6, kind: "block" },
  "BLOK-C3": { x: COLS[2], z: 2.6, w: 6, d: 3.6, kind: "block" },
  "GATE-1": { x: COLS[0], z: 6.6, w: 4, d: 2.4, kind: "gate" },
  "REST-01": { x: COLS[1], z: 6.6, w: 4, d: 2.4, kind: "rest" },
  "GATE-2": { x: COLS[2], z: 6.6, w: 4, d: 2.4, kind: "gate" },
};

/** World bounds used by the CSS map, including the water strip north of the docks. */
export const WORLD = { minX: -10.5, maxX: 10.5, minZ: -10.5, maxZ: 8.4, waterEdgeZ: -8.6 } as const;

export const HEATMAP_MODES = {
  density: { label: "Kepadatan orang", unit: "orang" },
  reports7d: { label: "Laporan 7 hari", unit: "laporan" },
  incidents90d: { label: "Kecelakaan 90 hari", unit: "kecelakaan" },
} as const;
export type HeatmapMode = keyof typeof HEATMAP_MODES;
export const HEATMAP_MODE_KEYS = ["density", "reports7d", "incidents90d"] as const;

export type HeatLevel = "low" | "mid" | "high";

/** Same thresholds as the zone list: thirds of the highest value across zones. */
export function heatLevel(value: number, max: number): HeatLevel {
  const intensity = max > 0 ? value / max : 0;
  return intensity >= 2 / 3 ? "high" : intensity >= 1 / 3 ? "mid" : "low";
}

export const HEAT_LEVEL_VAR: Record<HeatLevel, string> = {
  low: "var(--k3-safe)",
  mid: "var(--k3-warn)",
  high: "var(--k3-danger)",
};

export type ZoneStopWork = "active" | "cleared" | null;

export interface MapZone {
  zoneId: string;
  code: string;
  name: string;
  layout: ZoneLayout;
  value: number;
  level: HeatLevel;
  density: number;
  stopWork: ZoneStopWork;
}

type HeatmapZone = DashboardOverviewResponse["heatmapZones"][number];

/**
 * Joins the overview's heat map rows with the floor plan. Zones the plan doesn't know
 * (added later in the DB) get a spare slot on an extra row instead of disappearing.
 */
export function buildMapZones(
  zones: HeatmapZone[],
  mode: HeatmapMode,
  stopWorkByZone: ReadonlyMap<string, Exclude<ZoneStopWork, null>>,
): MapZone[] {
  const max = Math.max(0, ...zones.map((zone) => zone[mode]));
  let spare = 0;
  return zones.map((zone) => {
    const layout =
      ZONE_LAYOUT[zone.code] ??
      ({ x: -7 + (spare++ % 3) * 7, z: 9.6, w: 4, d: 1.6, kind: "rest" } satisfies ZoneLayout);
    return {
      zoneId: zone.zoneId,
      code: zone.code,
      name: zone.name,
      layout,
      value: zone[mode],
      level: heatLevel(zone[mode], max),
      density: zone.density,
      stopWork: stopWorkByZone.get(zone.zoneId) ?? null,
    };
  });
}

/** Small deterministic PRNG so container stacks and worker dots don't reshuffle on re-render. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Worker dots per zone: one per person, capped so a busy yard stays readable. */
export const MAX_DOTS_PER_ZONE = 24;

export function workerDotPositions(zone: MapZone): Array<{ x: number; z: number; phase: number }> {
  const count = Math.min(zone.density, MAX_DOTS_PER_ZONE);
  const rand = seededRandom(`workers:${zone.code}`);
  const { x, z, w, d } = zone.layout;
  return Array.from({ length: count }, () => ({
    x: x + (rand() - 0.5) * (w - 1),
    z: z + (rand() - 0.5) * (d - 0.8),
    phase: rand() * Math.PI * 2,
  }));
}
