import "./maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef } from "react";
import MapGL, { Layer, Marker, Source, type MapLayerMouseEvent, type MapRef } from "react-map-gl/maplibre";
import { useBasemapStyle } from "./useBasemapStyle";
import { layoutBounds, layoutToGeoJSON, worldToLngLat, zoneCentroid } from "./geo";
import type { MapPalette } from "./palette";
import { ZONE_LAYOUT, seededRandom } from "./zoneLayout";

export interface MiniMapZone {
  id: string;
  code: string;
  name: string;
}

export interface GeoMiniMapProps {
  zones: MiniMapZone[];
  /** Zone the worker is in now (sim state or GPS). */
  zoneId: string;
  palette: MapPalette;
  /** Static preview: no gestures, no clicks. */
  interactive?: boolean;
  /** Tapping a polygon picks that zone (simulator "pick on map"). */
  onPick?: (zoneId: string) => void;
}

/** Deterministic "you are here" spot inside the zone so it doesn't sit on the label. */
function youAreHere(code: string): [number, number] {
  const layout = ZONE_LAYOUT[code];
  const rand = seededRandom(`me:${code}`);
  return worldToLngLat(layout.x + (rand() - 0.5) * (layout.w - 1.2), layout.z + (rand() - 0.5) * (layout.d - 1));
}

export default function GeoMiniMap({ zones, zoneId, palette, interactive = false, onPick }: GeoMiniMapProps) {
  const mapRef = useRef<MapRef>(null);
  const basemap = useBasemapStyle(palette);
  const known = useMemo(() => zones.filter((zone) => ZONE_LAYOUT[zone.code]), [zones]);
  const current = known.find((zone) => zone.id === zoneId) ?? null;
  const idByCode = useMemo(() => new Map(known.map((zone) => [zone.code, zone.id])), [known]);

  const layouts = useMemo(() => Object.fromEntries(known.map((zone) => [zone.code, ZONE_LAYOUT[zone.code]])), [known]);
  const bounds = useMemo(() => layoutBounds(layouts), [layouts]);

  const geojson = useMemo(() => {
    const collection = layoutToGeoJSON(layouts);
    return {
      ...collection,
      features: collection.features.map((feature) => ({
        ...feature,
        properties: { ...feature.properties, current: current?.code === feature.properties.code ? 1 : 0 },
      })),
    };
  }, [layouts, current]);

  useEffect(() => {
    if (!current || !mapRef.current) return;
    const [lng, lat] = zoneCentroid(ZONE_LAYOUT[current.code]);
    mapRef.current.easeTo({ center: [lng, lat], duration: 600 });
  }, [current]);

  const handleClick = (event: MapLayerMouseEvent) => {
    const code = event.features?.[0]?.properties?.code;
    const id = typeof code === "string" ? idByCode.get(code) : undefined;
    if (id) onPick?.(id);
  };

  return (
    <MapGL
      ref={mapRef}
      mapStyle={basemap.mapStyle}
      onError={basemap.onError}
      onLoad={basemap.onLoad}
      initialViewState={{ bounds, fitBoundsOptions: { padding: 24 } }}
      interactive={interactive}
      interactiveLayerIds={onPick ? ["mini-fill"] : []}
      onClick={onPick ? handleClick : undefined}
      cursor={onPick ? "pointer" : "grab"}
      attributionControl={false}
      style={{ position: "absolute", inset: 0 }}
    >
      <Source id="mini-zones" type="geojson" data={geojson}>
        <Layer
          id="mini-fill"
          type="fill"
          paint={{
            "fill-color": palette.tint,
            "fill-opacity": ["case", ["==", ["get", "current"], 1], 0.55, 0.15],
          }}
        />
        <Layer
          id="mini-line"
          type="line"
          paint={{
            "line-color": palette.tint,
            "line-width": ["case", ["==", ["get", "current"], 1], 3, 1],
          }}
        />
      </Source>
      {current && (
        <Marker longitude={youAreHere(current.code)[0]} latitude={youAreHere(current.code)[1]} anchor="center" style={{ pointerEvents: "none" }}>
          <span role="img" aria-label={`Anda di ${current.name}`} className="relative block h-5 w-5">
            <span className="absolute inset-0 animate-ping rounded-full bg-[#0A84FF] opacity-50" />
            <span className="absolute inset-1 rounded-full border-2 border-white bg-[#0A84FF]" />
          </span>
        </Marker>
      )}
    </MapGL>
  );
}
