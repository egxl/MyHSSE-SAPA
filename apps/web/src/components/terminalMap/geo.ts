import type { Feature, FeatureCollection, Polygon } from "geojson";
import { ZONE_LAYOUT, type ZoneKind, type ZoneLayout } from "./zoneLayout";

/**
 * Real-world placement of the floor plan. `ZONE_LAYOUT` (world units, x east, z towards land) stays the
 * single source of truth: the 3D map and the real map both derive from it, so they always agree.
 */
export interface TerminalAnchor {
  /** Where the layout origin (x = 0, z = 0) sits. */
  lng: number;
  lat: number;
  /** Clockwise rotation of the layout, in degrees, so the docks line up with the real quay. */
  bearingDeg: number;
  /** Metres per world unit. */
  metersPerUnit: number;
}

/** Tanjung Priok container terminal. The bearing and scale are tuned once against the basemap (`?calibrate=1`). */
export const DEFAULT_ANCHOR: TerminalAnchor = {
  lng: 106.8868,
  lat: -6.1058,
  bearingDeg: 0,
  metersPerUnit: 45,
};

/** `"lng,lat,bearingDeg,metersPerUnit"` (the value of `VITE_TERMINAL_ANCHOR`); null when malformed. */
export function parseAnchor(raw: string | undefined): TerminalAnchor | null {
  if (!raw) return null;
  const parts = raw.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [lng, lat, bearingDeg, metersPerUnit] = parts as [number, number, number, number];
  if (Math.abs(lat) > 85 || Math.abs(lng) > 180 || metersPerUnit <= 0) return null;
  return { lng, lat, bearingDeg, metersPerUnit };
}

export function formatAnchor(anchor: TerminalAnchor): string {
  const round = (n: number, digits: number) => Number(n.toFixed(digits));
  return [round(anchor.lng, 6), round(anchor.lat, 6), round(anchor.bearingDeg, 1), round(anchor.metersPerUnit, 1)].join(",");
}

export const TERMINAL_ANCHOR: TerminalAnchor =
  parseAnchor(import.meta.env.VITE_TERMINAL_ANCHOR) ?? DEFAULT_ANCHOR;

/** Anchor in use. Only the dev-only ?calibrate=1 overlay changes it at runtime. */
let activeAnchor: TerminalAnchor = TERMINAL_ANCHOR;
export const getActiveAnchor = (): TerminalAnchor => activeAnchor;
export function setActiveAnchor(anchor: TerminalAnchor): void {
  activeAnchor = anchor;
}

const METERS_PER_DEG_LAT = 110_574;
const METERS_PER_DEG_LNG_AT_EQUATOR = 111_320;

/** World point (x east, z towards land) to [lng, lat]. */
export function worldToLngLat(x: number, z: number, anchor: TerminalAnchor = activeAnchor): [number, number] {
  const east = x * anchor.metersPerUnit;
  const north = -z * anchor.metersPerUnit;
  const theta = (anchor.bearingDeg * Math.PI) / 180;
  // Clockwise rotation as seen on the map.
  const rotatedEast = east * Math.cos(theta) + north * Math.sin(theta);
  const rotatedNorth = -east * Math.sin(theta) + north * Math.cos(theta);
  const lng = anchor.lng + rotatedEast / (METERS_PER_DEG_LNG_AT_EQUATOR * Math.cos((anchor.lat * Math.PI) / 180));
  const lat = anchor.lat + rotatedNorth / METERS_PER_DEG_LAT;
  return [lng, lat];
}

export interface ZoneFeatureProps {
  code: string;
  kind: ZoneKind;
}

export type ZoneFeature = Feature<Polygon, ZoneFeatureProps>;

/** One closed rectangle ring (first point repeated) per zone. */
export function layoutToGeoJSON(
  layout: Record<string, ZoneLayout> = ZONE_LAYOUT,
  anchor: TerminalAnchor = activeAnchor,
): FeatureCollection<Polygon, ZoneFeatureProps> {
  const features: ZoneFeature[] = Object.entries(layout).map(([code, zone]) => {
    const { x, z, w, d } = zone;
    const corners: Array<[number, number]> = [
      [x - w / 2, z - d / 2],
      [x + w / 2, z - d / 2],
      [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2],
    ];
    const ring = corners.map(([cx, cz]) => worldToLngLat(cx, cz, anchor));
    ring.push(ring[0]!);
    return {
      type: "Feature",
      properties: { code, kind: zone.kind },
      geometry: { type: "Polygon", coordinates: [ring] },
    };
  });
  return { type: "FeatureCollection", features };
}

/** Zone centre as [lng, lat]. */
export function zoneCentroid(zone: ZoneLayout, anchor: TerminalAnchor = activeAnchor): [number, number] {
  return worldToLngLat(zone.x, zone.z, anchor);
}

/** Ray casting; the ring must be closed. */
export function pointInRing(lng: number, lat: number, ring: Array<[number, number]> | number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Code of the zone polygon that contains the point, or null when it is outside the terminal. */
export function zoneAtPoint(
  lng: number,
  lat: number,
  layout: Record<string, ZoneLayout> = ZONE_LAYOUT,
  anchor: TerminalAnchor = activeAnchor,
): string | null {
  for (const feature of layoutToGeoJSON(layout, anchor).features) {
    if (pointInRing(lng, lat, feature.geometry.coordinates[0]!)) return feature.properties.code;
  }
  return null;
}

/** Bounding box [west, south, east, north] of all zones. */
export function layoutBounds(
  layout: Record<string, ZoneLayout> = ZONE_LAYOUT,
  anchor: TerminalAnchor = activeAnchor,
): [number, number, number, number] {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const feature of layoutToGeoJSON(layout, anchor).features) {
    for (const [lng, lat] of feature.geometry.coordinates[0]!) {
      west = Math.min(west, lng); east = Math.max(east, lng);
      south = Math.min(south, lat); north = Math.max(north, lat);
    }
  }
  return [west, south, east, north];
}
