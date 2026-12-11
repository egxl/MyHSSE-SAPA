import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANCHOR,
  fitAnchor,
  formatAnchor,
  layoutBounds,
  layoutToGeoJSON,
  parseAnchor,
  pointInRing,
  worldToLngLat,
  zoneAtPoint,
  zoneCentroid,
} from "../components/terminalMap/geo";
import { ZONE_LAYOUT } from "../components/terminalMap/zoneLayout";

describe("layoutToGeoJSON", () => {
  const collection = layoutToGeoJSON(ZONE_LAYOUT, DEFAULT_ANCHOR);

  it("makes one polygon per zone, 12 in total", () => {
    expect(Object.keys(ZONE_LAYOUT)).toHaveLength(12);
    expect(collection.features).toHaveLength(12);
    expect(collection.features.map((f) => f.properties.code).sort()).toEqual(Object.keys(ZONE_LAYOUT).sort());
  });

  it("closes every ring with 5 points", () => {
    for (const feature of collection.features) {
      const ring = feature.geometry.coordinates[0]!;
      expect(ring).toHaveLength(5);
      expect(ring[0]).toEqual(ring[4]);
    }
  });

  it("keeps the layout shape: docks lie north of the land side", () => {
    const lat = (code: string) => zoneCentroid(ZONE_LAYOUT[code]!, DEFAULT_ANCHOR)[1];
    expect(lat("DRM-B")).toBeGreaterThan(lat("LAP-B"));
    expect(lat("LAP-B")).toBeGreaterThan(lat("GATE-1"));
    const lng = (code: string) => zoneCentroid(ZONE_LAYOUT[code]!, DEFAULT_ANCHOR)[0];
    expect(lng("DRM-A")).toBeLessThan(lng("DRM-C"));
  });

  it("scales with metersPerUnit and rotates with the bearing", () => {
    const [lng0, lat0] = worldToLngLat(0, 0, DEFAULT_ANCHOR);
    expect([lng0, lat0]).toEqual([DEFAULT_ANCHOR.lng, DEFAULT_ANCHOR.lat]);
    const east = worldToLngLat(10, 0, { ...DEFAULT_ANCHOR, bearingDeg: 0 });
    const eastX2 = worldToLngLat(10, 0, { ...DEFAULT_ANCHOR, bearingDeg: 0, metersPerUnit: DEFAULT_ANCHOR.metersPerUnit * 2 });
    expect(eastX2[0] - DEFAULT_ANCHOR.lng).toBeCloseTo(2 * (east[0] - DEFAULT_ANCHOR.lng), 9);
    // A clockwise 90Â° turn sends "east" to "south".
    const turned = worldToLngLat(10, 0, { ...DEFAULT_ANCHOR, bearingDeg: 90 });
    expect(turned[1]).toBeLessThan(DEFAULT_ANCHOR.lat);
    expect(turned[0]).toBeCloseTo(DEFAULT_ANCHOR.lng, 6);
  });
});

describe("zoneAtPoint", () => {
  it("finds every zone from its own centroid", () => {
    for (const [code, layout] of Object.entries(ZONE_LAYOUT)) {
      const [lng, lat] = zoneCentroid(layout, DEFAULT_ANCHOR);
      expect(zoneAtPoint(lng, lat, ZONE_LAYOUT, DEFAULT_ANCHOR)).toBe(code);
    }
  });

  it("returns null outside the terminal", () => {
    expect(zoneAtPoint(DEFAULT_ANCHOR.lng + 0.5, DEFAULT_ANCHOR.lat, ZONE_LAYOUT, DEFAULT_ANCHOR)).toBeNull();
    expect(zoneAtPoint(0, 0, ZONE_LAYOUT, DEFAULT_ANCHOR)).toBeNull();
  });

  it("respects a rotated anchor", () => {
    const anchor = { ...DEFAULT_ANCHOR, bearingDeg: 25 };
    const [lng, lat] = zoneCentroid(ZONE_LAYOUT["LAP-C"]!, anchor);
    expect(zoneAtPoint(lng, lat, ZONE_LAYOUT, anchor)).toBe("LAP-C");
  });

  it("does ray casting on a plain square", () => {
    const square = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
    expect(pointInRing(1, 1, square)).toBe(true);
    expect(pointInRing(3, 1, square)).toBe(false);
  });
});

describe("anchor config", () => {
  it("parses and formats VITE_TERMINAL_ANCHOR", () => {
    expect(parseAnchor("106.9,-6.1,12.5,40")).toEqual({ lng: 106.9, lat: -6.1, bearingDeg: 12.5, metersPerUnit: 40 });
    expect(parseAnchor("nope")).toBeNull();
    expect(parseAnchor("1,2,3")).toBeNull();
    expect(parseAnchor("106.9,-95,0,40")).toBeNull();
    expect(parseAnchor(undefined)).toBeNull();
    expect(parseAnchor(formatAnchor(DEFAULT_ANCHOR))).toEqual(DEFAULT_ANCHOR);
  });

  it("gives bounds around the anchor", () => {
    const [w, s, e, n] = layoutBounds(ZONE_LAYOUT, DEFAULT_ANCHOR);
    expect(w).toBeLessThan(DEFAULT_ANCHOR.lng);
    expect(e).toBeGreaterThan(DEFAULT_ANCHOR.lng);
    expect(s).toBeLessThan(DEFAULT_ANCHOR.lat);
    expect(n).toBeGreaterThan(DEFAULT_ANCHOR.lat);
  });
});

describe("fitAnchor", () => {
  const eastWest = { start: [0, 0], end: [0.01, 0], waterSide: "left" } as const;

  it("faces north along an east-west quay", () => {
    const anchor = fitAnchor(eastWest, { landDepth: 500 });
    expect(anchor.bearingDeg).toBeCloseTo(0);
    expect(anchor.lat).toBeLessThan(0);
  });

  it("faces east along a north-south quay", () => {
    const anchor = fitAnchor({
      start: [0, 0], end: [0, 0.01], waterSide: "right",
    }, { landDepth: 500 });
    expect(anchor.bearingDeg).toBeCloseTo(90);
    expect(anchor.lng).toBeLessThan(0);
  });

  it("limits scale by the shorter of the available length and depth", () => {
    expect(fitAnchor(eastWest, { landDepth: 100 }).metersPerUnit).toBeCloseTo(100 / 16.1);
    expect(fitAnchor(eastWest, { landDepth: 2000 }).metersPerUnit).toBeCloseTo(1113.2 / 20);
  });

  it("centres the outer dock edge on the quay within one metre", () => {
    const quay = { start: [106.9, -6.11], end: [106.9, -6.1], waterSide: "right" } as const;
    const anchor = fitAnchor(quay, { landDepth: 500 });
    const [lng, lat] = worldToLngLat(0, -8.3, anchor);
    expect(Math.abs(lng - 106.9) * 111320).toBeLessThan(1);
    expect(Math.abs(lat - (-6.105)) * 110574).toBeLessThan(1);
  });
});
