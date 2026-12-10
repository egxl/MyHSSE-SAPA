import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef } from "react";
import MapGL, { Layer, Marker, Source, type MapLayerMouseEvent, type MapRef } from "react-map-gl/maplibre";
import type { FillLayerSpecification, LineLayerSpecification } from "maplibre-gl";
import { layoutBounds, layoutToGeoJSON, zoneCentroid } from "./geo";
import type { MapPalette } from "./palette";
import { HEAT_LEVEL_VAR, type MapZone } from "./zoneLayout";

export const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

/** OpenFreeMap styles (checked 2026-12-11: positron, bright, liberty, dark and fiord answer 200). */
export const MAP_STYLE_LIGHT = "https://tiles.openfreemap.org/styles/positron";
export const MAP_STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";

export function mapStyleUrl(dark: boolean): string {
  return dark ? MAP_STYLE_DARK : MAP_STYLE_LIGHT;
}

export interface GeoTerminalMapProps {
  zones: MapZone[];
  selectedId: string | null;
  onSelect: (zoneId: string) => void;
  palette: MapPalette;
}

const LEVEL_COLOR = (palette: MapPalette) => ({ low: palette.safe, mid: palette.warn, high: palette.danger });

export default function GeoTerminalMap({ zones, selectedId, onSelect, palette }: GeoTerminalMapProps) {
  const mapRef = useRef<MapRef>(null);

  const layouts = useMemo(() => Object.fromEntries(zones.map((zone) => [zone.zoneId, zone.layout])), [zones]);
  const bounds = useMemo(() => layoutBounds(layouts), [layouts]);

  const geojson = useMemo(() => {
    const colors = LEVEL_COLOR(palette);
    const byId = new Map(zones.map((zone) => [zone.zoneId, zone]));
    const collection = layoutToGeoJSON(layouts);
    return {
      ...collection,
      features: collection.features.map((feature) => {
        const zone = byId.get(feature.properties.code)!;
        return {
          ...feature,
          properties: {
            ...feature.properties,
            color: colors[zone.level],
            selected: zone.zoneId === selectedId ? 1 : 0,
            stopWork: zone.stopWork === "active" ? 1 : 0,
          },
        };
      }),
    };
  }, [layouts, zones, palette, selectedId]);

  // Selecting a zone eases the camera to it.
  useEffect(() => {
    const zone = zones.find((candidate) => candidate.zoneId === selectedId);
    if (!zone || !mapRef.current) return;
    const [lng, lat] = zoneCentroid(zone.layout);
    mapRef.current.easeTo({ center: [lng, lat], zoom: Math.max(mapRef.current.getZoom(), 16.5), duration: 700 });
  }, [selectedId, zones]);

  const fill: Omit<FillLayerSpecification, "source"> = {
    id: "zones-fill",
    type: "fill",
    paint: { "fill-color": ["get", "color"], "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.7, 0.45] },
  };
  const outline: Omit<LineLayerSpecification, "source"> = {
    id: "zones-line",
    type: "line",
    paint: {
      "line-color": ["case", ["==", ["get", "selected"], 1], palette.tint, ["get", "color"]],
      "line-width": ["case", ["==", ["get", "selected"], 1], 3, 1.5],
    },
  };

  const handleClick = (event: MapLayerMouseEvent) => {
    const id = event.features?.[0]?.properties?.code;
    if (typeof id === "string") onSelect(id);
  };

  return (
    <MapGL
      ref={mapRef}
      mapStyle={mapStyleUrl(palette.dark)}
      initialViewState={{ bounds, fitBoundsOptions: { padding: 36 } }}
      interactiveLayerIds={["zones-fill"]}
      onClick={handleClick}
      cursor="pointer"
      attributionControl={{ compact: false, customAttribution: OSM_ATTRIBUTION }}
      style={{ position: "absolute", inset: 0 }}
      maxPitch={60}
    >
      <Source id="zones" type="geojson" data={geojson}>
        <Layer {...fill} />
        <Layer {...outline} />
      </Source>
      {zones.map((zone) => {
        const [lng, lat] = zoneCentroid(zone.layout);
        return (
          <Marker key={zone.zoneId} longitude={lng} latitude={lat} anchor="center" style={{ pointerEvents: "none" }}>
            <span
              className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none"
              style={{ background: palette.dark ? "rgba(0,0,0,.55)" : "rgba(255,255,255,.8)", color: palette.label }}
            >
              {zone.code}
              <span className="ml-1 apple-tabular" style={{ color: HEAT_LEVEL_VAR[zone.level] }}>
                {zone.density}
              </span>
            </span>
          </Marker>
        );
      })}
    </MapGL>
  );
}
